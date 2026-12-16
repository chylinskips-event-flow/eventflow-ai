"use server";

import { revalidatePath } from "next/cache";
import { invalidatePublicEvent } from "@/lib/public-event-tags";
import { createAdminClient } from "@/lib/supabase/admin";
import { getOwnEvent } from "@/lib/events";
import {
  type SectionType,
  type GaleriaImage,
  ALL_SECTION_TYPES,
  IMAGE_LIMITS,
  isImageSectionType,
  validateSectionContent,
  defaultContent,
  getEventSections,
  SECTION_LIMITS,
} from "@/lib/event-sections";
import {
  ALWAYS_VISIBLE_BLOCK,
  BUILTIN_BLOCKS,
  findLayoutItem,
  isBuiltinBlock,
  normalizeOrder,
  resolvePageLayout,
  virtualKey,
} from "@/lib/event-page-layout";
import sharp from "sharp";
import { parseSectionStyle, validateSectionStyle, type SectionStyle } from "@/lib/event-section-style";
import { featureGate } from "@/lib/entitlements";
import { ORGANIZER_IMAGE_MAX_BYTES } from "@/lib/upload-validation";
import { MAX_INPUT_PIXELS } from "@/lib/gallery-core";
import { referencedImagePaths } from "@/lib/section-blocks";
import { parseRegisterIntro, validateRegisterIntro } from "@/lib/register-intro";
import { renderMarkdown } from "@/lib/markdown";
import { findTemplate, templateSectionStyle } from "@/lib/page-templates";
import { parsePageStyle } from "@/lib/event-page-style";
import { eventUsesTickets } from "@/lib/tickets";

const STORAGE_BUCKET = "event-sections";
const MAX_IMAGE_BYTES = ORGANIZER_IMAGE_MAX_BYTES;
const ALLOWED_IMAGE_TYPES = ["image/jpeg", "image/png", "image/webp"];

export async function createEventSection(
  eventId: string,
  type: SectionType,
): Promise<{ ok: boolean; error?: string }> {
  const event = await getOwnEvent(eventId);
  if (!event) return { ok: false, error: "Brak dostępu." };
  if (!ALL_SECTION_TYPES.includes(type)) return { ok: false, error: "Nieznany rodzaj sekcji." };
  const gate = await featureGate(event.organization_id, "page_builder");
  if (!gate.ok) return { ok: false, error: gate.message };
  if (type === "galeria") {
    const galleryGate = await featureGate(event.organization_id, "photo_gallery");
    if (!galleryGate.ok) return { ok: false, error: galleryGate.message };
  }

  const existing = await getEventSections(eventId);
  const maxPos = existing.reduce((m, s) => Math.max(m, s.position), -1);

  const supabase = createAdminClient();
  const { data: created, error } = await supabase
    .from("event_sections")
    .insert({
      event_id: eventId,
      type,
      position: maxPos + 1,
      enabled: true,
      content: defaultContent(type),
    })
    .select("id")
    .single();

  if (error || !created) return { ok: false, error: "Nie udało się dodać sekcji." };

  // Gdy organizator ułożył już stronę (rejestracja ma swój wiersz), nowa sekcja staje przed
  // rejestracją, a nie pod nią. W dawnym układzie rejestracja i tak jest na końcu.
  const layout = resolvePageLayout(await getEventSections(eventId));
  const register = layout.find((i) => i.kind === "builtin" && i.type === ALWAYS_VISIBLE_BLOCK && !i.virtual);
  if (register) {
    const keys = layout.map((i) => i.key).filter((k) => k !== created.id);
    keys.splice(keys.indexOf(register.key), 0, created.id);
    await materializeLayout(eventId, keys);
  }

  invalidatePublicEvent(eventId);
  revalidatePath(`/admin/events/${eventId}/content`);
  return { ok: true };
}

export async function updateEventSectionContent(
  eventId: string,
  sectionId: string,
  content: Record<string, unknown>,
): Promise<{ ok: boolean; error?: string }> {
  const event = await getOwnEvent(eventId);
  if (!event) return { ok: false, error: "Brak dostępu." };
  const gate = await featureGate(event.organization_id, "page_builder");
  if (!gate.ok) return { ok: false, error: gate.message };

  const supabase = createAdminClient();
  const { data: section } = await supabase
    .from("event_sections")
    .select("type, content")
    .eq("id", sectionId)
    .eq("event_id", eventId)
    .maybeSingle();

  if (!section) return { ok: false, error: "Sekcja nie istnieje." };
  if (isBuiltinBlock(section.type)) return { ok: false, error: "Ten blok wypełniasz w jego zakładce." };

  // Zdjęcia zmieniają tylko uploadGaleriaImage/removeGaleriaImage. Formularz może wysłać migawkę
  // sprzed wgrania, więc listę plików bierzemy z bazy; z formularza tylko opis i link przy zdjęciu.
  if (isImageSectionType(section.type)) {
    const stored = section.content as Record<string, unknown> | null;
    const storedImages = Array.isArray(stored?.images) ? (stored.images as GaleriaImage[]) : [];
    const sent = Array.isArray(content.images) ? (content.images as GaleriaImage[]) : [];
    const byPath = new Map(sent.filter((i) => i && typeof i.storage_path === "string").map((i) => [i.storage_path, i]));
    content = {
      ...content,
      images: storedImages.map((img) => {
        const s = byPath.get(img.storage_path);
        if (!s) return img;
        const alt = typeof s.alt === "string" ? s.alt.trim().slice(0, 200) : img.alt;
        const url = typeof s.url === "string" ? s.url.trim().slice(0, 500) : img.url;
        return { storage_path: img.storage_path, ...(alt ? { alt } : {}), ...(url ? { url } : {}) };
      }),
    };
  }

  // Własny układ: w puli zostają tylko zdjęcia wskazane przez bloki; resztę (zdjęcie zmienione albo
  // blok usunięty w edytorze) kasujemy po zapisie.
  let dropped: string[] = [];
  if (section.type === "bloki") {
    const used = referencedImagePaths(content.columns);
    const pool = (content.images as GaleriaImage[]) ?? [];
    dropped = pool.map((i) => i.storage_path).filter((p) => !used.has(p));
    content = { ...content, images: pool.filter((i) => used.has(i.storage_path)) };
  }

  // Wygląd sekcji zmienia tylko updateEventSectionStyle — formularz treści go nie nadpisuje.
  const storedStyle = (section.content as Record<string, unknown> | null)?.style;
  content = { ...content, style: storedStyle };
  if (storedStyle === undefined) delete content.style;

  const validationError = validateSectionContent(section.type as SectionType, content);
  if (validationError) return { ok: false, error: validationError };

  const { error } = await supabase
    .from("event_sections")
    .update({ content, updated_at: new Date().toISOString() })
    .eq("id", sectionId)
    .eq("event_id", eventId);

  if (error) return { ok: false, error: "Nie udało się zapisać sekcji." };

  const ownFiles = dropped.filter((p) => p.startsWith(`${eventId}/${sectionId}/`));
  if (ownFiles.length) await supabase.storage.from(STORAGE_BUCKET).remove(ownFiles).catch(() => {});

  invalidatePublicEvent(eventId);
  revalidatePath(`/admin/events/${eventId}/content`);
  return { ok: true };
}

/**
 * Zapisuje bloki stałe, których jeszcze nie ma w bazie, i numeruje pozycje według `orderedKeys`
 * (albo obecnego układu). Zwraca mapę klucz → id wiersza.
 */
async function materializeLayout(eventId: string, orderedKeys?: string[]): Promise<Map<string, string> | null> {
  const supabase = createAdminClient();
  const rows = await getEventSections(eventId);
  // Podwójne wiersze bloku (dwa zapisy naraz z różnych kart) — zostaje ten, którego używa układ.
  const keep = new Set(resolvePageLayout(rows).map((i) => i.key));
  const duplicates = rows.filter((r) => isBuiltinBlock(r.type) && !keep.has(r.id)).map((r) => r.id);
  if (duplicates.length) await supabase.from("event_sections").delete().in("id", duplicates).eq("event_id", eventId);
  const layout = resolvePageLayout(rows.filter((r) => !duplicates.includes(r.id)));
  const keys = normalizeOrder(layout, orderedKeys ?? layout.map((i) => i.key));
  const ids = new Map<string, string>();
  for (const item of layout) if (!(item.kind === "builtin" && item.virtual)) ids.set(item.key, item.key);

  const missing = layout.filter((i) => i.kind === "builtin" && i.virtual);
  if (missing.length > 0) {
    const { data, error } = await supabase
      .from("event_sections")
      .insert(
        missing.map((i) => ({
          event_id: eventId,
          type: i.type,
          position: keys.indexOf(i.key),
          enabled: true,
          content: {},
        })),
      )
      .select("id, type");
    if (error || !data) return null;
    for (const row of data as { id: string; type: string }[]) {
      if (isBuiltinBlock(row.type)) ids.set(virtualKey(row.type), row.id);
    }
  }

  const now = new Date().toISOString();
  const results = await Promise.all(
    keys.map((key, index) => {
      const id = ids.get(key);
      if (!id) return Promise.resolve({ error: null });
      return supabase
        .from("event_sections")
        .update({ position: index, updated_at: now })
        .eq("id", id)
        .eq("event_id", eventId);
    }),
  );
  if (results.some((r) => r.error)) return null;
  return ids;
}

export async function toggleEventSection(
  eventId: string,
  key: string,
  enabled: boolean,
): Promise<{ ok: boolean; error?: string }> {
  const event = await getOwnEvent(eventId);
  if (!event) return { ok: false, error: "Brak dostępu." };

  const supabase = createAdminClient();
  const layout = resolvePageLayout(await getEventSections(eventId));
  const item = findLayoutItem(layout, key);
  if (!item) return { ok: false, error: "Sekcja nie istnieje." };

  // Ponowne pokazanie sekcji to edycja strony — wymaga kreatora w pakiecie (ukrycie działa zawsze).
  if (enabled && item.kind === "section") {
    const gate = await featureGate(event.organization_id, "page_builder");
    if (!gate.ok) return { ok: false, error: gate.message };
  }

  let id = item.key;
  if (item.kind === "builtin") {
    if (item.type === ALWAYS_VISIBLE_BLOCK) return { ok: false, error: "Rejestracji nie da się ukryć." };
    const gate = await featureGate(event.organization_id, "page_builder");
    if (!gate.ok) return { ok: false, error: gate.message };
    const ids = item.virtual ? await materializeLayout(eventId) : null;
    if (item.virtual) {
      const created = ids?.get(item.key);
      if (!created) return { ok: false, error: "Nie udało się zmienić widoczności sekcji." };
      id = created;
    }
  }

  const { data, error } = await supabase
    .from("event_sections")
    .update({ enabled, updated_at: new Date().toISOString() })
    .eq("id", id)
    .eq("event_id", eventId)
    .select("id");

  invalidatePublicEvent(eventId);
  revalidatePath(`/admin/events/${eventId}/content`);
  if (error || !data?.length) return { ok: false, error: "Nie udało się zmienić widoczności sekcji." };
  return { ok: true };
}

export async function deleteEventSection(
  eventId: string,
  sectionId: string,
): Promise<{ ok: boolean; error?: string }> {
  const event = await getOwnEvent(eventId);
  if (!event) return { ok: false, error: "Brak dostępu." };

  const supabase = createAdminClient();
  const { data, error } = await supabase
    .from("event_sections")
    .delete()
    .eq("id", sectionId)
    .eq("event_id", eventId)
    .not("type", "in", `(${BUILTIN_BLOCKS.join(",")})`)
    .select("id, type");

  invalidatePublicEvent(eventId);
  revalidatePath(`/admin/events/${eventId}/content`);
  if (error || !data?.length) return { ok: false, error: "Nie udało się usunąć sekcji." };

  // Pliki sekcji ze zdjęciami leżą pod {eventId}/{sectionId}/ — sprzątamy je po usunięciu (best-effort).
  // Każda sekcja może mieć pliki (zdjęcia albo tło), więc sprzątamy zawsze.
  await removeSectionFiles(eventId, sectionId).catch(() => {});
  return { ok: true };
}

async function removeSectionFiles(eventId: string, sectionId: string): Promise<void> {
  const supabase = createAdminClient();
  const prefix = `${eventId}/${sectionId}`;
  const { data: files } = await supabase.storage.from(STORAGE_BUCKET).list(prefix, { limit: 1000 });
  const paths = (files ?? []).map((f) => `${prefix}/${f.name}`);
  if (paths.length > 0) await supabase.storage.from(STORAGE_BUCKET).remove(paths);
}

/** Nowa kolejność bloków i sekcji. Klucze: id wiersza albo `builtin:{typ}` dla bloku bez wiersza. */
export async function reorderEventSections(
  eventId: string,
  orderedKeys: string[],
): Promise<{ ok: boolean; error?: string }> {
  const event = await getOwnEvent(eventId);
  if (!event) return { ok: false, error: "Brak dostępu." };
  const gate = await featureGate(event.organization_id, "page_builder");
  if (!gate.ok) return { ok: false, error: gate.message };
  if (!Array.isArray(orderedKeys) || orderedKeys.some((k) => typeof k !== "string")) {
    return { ok: false, error: "Nieprawidłowa kolejność." };
  }

  const ids = await materializeLayout(eventId, orderedKeys);
  invalidatePublicEvent(eventId);
  revalidatePath(`/admin/events/${eventId}/content`);
  if (!ids) return { ok: false, error: "Nie udało się zapisać kolejności sekcji." };
  return { ok: true };
}

export async function uploadGaleriaImage(
  eventId: string,
  sectionId: string,
  formData: FormData,
): Promise<{ ok: boolean; error?: string; storage_path?: string; public_url?: string }> {
  const event = await getOwnEvent(eventId);
  if (!event) return { ok: false, error: "Brak dostępu." };

  const file = formData.get("image");
  if (!(file instanceof File) || file.size === 0)
    return { ok: false, error: "Wybierz plik." };
  if (!ALLOWED_IMAGE_TYPES.includes(file.type))
    return { ok: false, error: "Dozwolone formaty: JPEG, PNG, WebP." };
  if (file.size > MAX_IMAGE_BYTES)
    return { ok: false, error: "Plik nie może być większy niż 4 MB." };

  const supabase = createAdminClient();

  // Sekcja musi istnieć w tym wydarzeniu, zanim cokolwiek trafi do Storage.
  const { data: section } = await supabase
    .from("event_sections")
    .select("type, content")
    .eq("id", sectionId)
    .eq("event_id", eventId)
    .maybeSingle();

  if (!section || !isImageSectionType(section.type)) return { ok: false, error: "Sekcja nie istnieje." };
  const gate = await featureGate(event.organization_id, section.type === "galeria" ? "photo_gallery" : "page_builder");
  if (!gate.ok) return { ok: false, error: gate.message };
  const limit = IMAGE_LIMITS[section.type];
  const current = Array.isArray((section.content as Record<string, unknown>)?.images)
    ? ((section.content as Record<string, unknown>).images as GaleriaImage[])
    : [];
  if (limit > 1 && current.length >= limit) return { ok: false, error: `Ta sekcja mieści najwyżej ${limit} zdjęć.` };

  // Uszkodzony albo nie-obrazowy plik (mimo poprawnego typu) → czytelny komunikat zamiast wyjątku.
  let webpBuffer: Buffer;
  try {
    const buffer = Buffer.from(await file.arrayBuffer());
    webpBuffer = await sharp(buffer, { limitInputPixels: MAX_INPUT_PIXELS })
      .resize({ width: section.type === "logotypy" ? 600 : 1920, withoutEnlargement: true })
      .webp({ quality: 80 })
      .toBuffer();
  } catch {
    return { ok: false, error: "Nie udało się odczytać obrazu. Plik może być uszkodzony. Wybierz inny plik JPG, PNG lub WebP." };
  }

  const path = `${eventId}/${sectionId}/${Date.now()}.webp`;

  const { error: uploadError } = await supabase.storage
    .from(STORAGE_BUCKET)
    .upload(path, webpBuffer, { contentType: "image/webp", upsert: false });

  if (uploadError) return { ok: false, error: "Nie udało się wgrać zdjęcia." };

  const { data: { publicUrl } } = supabase.storage
    .from(STORAGE_BUCKET)
    .getPublicUrl(path);

  // Sekcja na jedno zdjęcie (tekst ze zdjęciem): nowe zastępuje stare, stary plik kasujemy po zapisie.
  const replaced = limit === 1 ? current : [];
  const nextImages = limit === 1 ? [{ storage_path: path, alt: current[0]?.alt ?? "" }] : [...current, { storage_path: path, alt: "" }];

  const { data: updated, error: updateError } = await supabase
    .from("event_sections")
    .update({
      content: { ...(section.content as Record<string, unknown>), images: nextImages },
      updated_at: new Date().toISOString(),
    })
    .eq("id", sectionId)
    .eq("event_id", eventId)
    .select("id");

  if (updateError || !Array.isArray(updated) || updated.length === 0) {
    // Zdjęcie nie trafiło do sekcji — nie zostawiamy pliku bez odwołania.
    await supabase.storage.from(STORAGE_BUCKET).remove([path]);
    return { ok: false, error: "Nie udało się zapisać zdjęcia w sekcji. Spróbuj ponownie." };
  }
  const oldPaths = replaced.map((i) => i.storage_path).filter((p) => p.startsWith(`${eventId}/${sectionId}/`));
  if (oldPaths.length) await supabase.storage.from(STORAGE_BUCKET).remove(oldPaths).catch(() => {});

  invalidatePublicEvent(eventId);
  revalidatePath(`/admin/events/${eventId}/content`);
  return { ok: true, storage_path: path, public_url: publicUrl };
}

export async function removeGaleriaImage(
  eventId: string,
  sectionId: string,
  storagePath: string,
): Promise<{ ok: boolean; error?: string }> {
  const event = await getOwnEvent(eventId);
  if (!event) return { ok: false, error: "Brak dostępu." };

  const supabase = createAdminClient();
  const { data: section } = await supabase
    .from("event_sections")
    .select("content")
    .eq("id", sectionId)
    .eq("event_id", eventId)
    .maybeSingle();

  if (!section) return { ok: false, error: "Sekcja nie istnieje." };

  const images = Array.isArray((section.content as Record<string, unknown>).images)
    ? ((section.content as Record<string, unknown>).images as { storage_path: string }[])
    : [];

  // storagePath przychodzi od klienta: kasujemy tylko plik zapisany w tej sekcji tego wydarzenia.
  if (!images.some((img) => img.storage_path === storagePath)) return { ok: false, error: "Zdjęcie nie istnieje." };
  if (!storagePath.startsWith(`${eventId}/${sectionId}/`)) return { ok: false, error: "Zdjęcie nie istnieje." };
  const filtered = images.filter((img) => img.storage_path !== storagePath);

  const { error } = await supabase
    .from("event_sections")
    .update({
      content: { ...(section.content as Record<string, unknown>), images: filtered },
      updated_at: new Date().toISOString(),
    })
    .eq("id", sectionId)
    .eq("event_id", eventId);

  if (error) return { ok: false, error: "Nie udało się usunąć zdjęcia." };

  // Plik usuwamy po zapisie sekcji (best-effort), żeby strona nie wskazywała brakującego pliku.
  await supabase.storage.from(STORAGE_BUCKET).remove([storagePath]).catch(() => {});

  invalidatePublicEvent(eventId);
  revalidatePath(`/admin/events/${eventId}/content`);
  return { ok: true };
}

// ---- Wygląd sekcji ----------------------------------------------------------

/**
 * Sekcja do zmiany wyglądu: sekcja dodatkowa albo blok stały (klucz `builtin:{typ}` dla bloku bez
 * wiersza — wtedy najpierw zapisujemy układ, żeby blok miał wiersz z treścią).
 */
async function loadOwnSection(eventId: string, key: string) {
  const event = await getOwnEvent(eventId);
  if (!event) return { error: "Brak dostępu." } as const;
  const gate = await featureGate(event.organization_id, "page_builder");
  if (!gate.ok) return { error: gate.message } as const;
  const supabase = createAdminClient();
  let item = findLayoutItem(resolvePageLayout(await getEventSections(eventId)), key);
  if (!item) return { error: "Sekcja nie istnieje." } as const;
  if (item.kind === "builtin" && item.virtual) {
    const ids = await materializeLayout(eventId);
    const id = ids?.get(item.key);
    if (!id) return { error: "Nie udało się zapisać układu strony." } as const;
    item = { ...item, key: id, virtual: false };
  }
  const { data: section } = await supabase
    .from("event_sections")
    .select("type, content")
    .eq("id", item.key)
    .eq("event_id", eventId)
    .maybeSingle();
  if (!section) return { error: "Sekcja nie istnieje." } as const;
  return { supabase, id: item.key, type: section.type as string, content: (section.content ?? {}) as Record<string, unknown> } as const;
}

/** Tło, szerokość, wyrównanie i napis w menu. Zdjęcie tła zmienia tylko upload/remove poniżej. */
export async function updateEventSectionStyle(
  eventId: string,
  sectionKey: string,
  input: Omit<SectionStyle, "background_image">,
): Promise<{ ok: boolean; error?: string }> {
  const invalid = validateSectionStyle(input);
  if (invalid) return { ok: false, error: invalid };
  const loaded = await loadOwnSection(eventId, sectionKey);
  if ("error" in loaded) return { ok: false, error: loaded.error };
  const sectionId = loaded.id;

  const current = parseSectionStyle(loaded.content.style);
  if (input.background === "zdjecie" && !current.background_image) {
    return { ok: false, error: "Najpierw wgraj zdjęcie tła." };
  }
  const style = parseSectionStyle({ ...input, background_image: current.background_image });
  const { error } = await loaded.supabase
    .from("event_sections")
    .update({ content: { ...loaded.content, style }, updated_at: new Date().toISOString() })
    .eq("id", sectionId)
    .eq("event_id", eventId);
  if (error) return { ok: false, error: "Nie udało się zapisać wyglądu sekcji." };
  invalidatePublicEvent(eventId);
  revalidatePath(`/admin/events/${eventId}/content`);
  return { ok: true };
}

export async function uploadSectionBackground(
  eventId: string,
  sectionKey: string,
  formData: FormData,
): Promise<{ ok: boolean; error?: string; storage_path?: string; public_url?: string }> {
  const file = formData.get("image");
  if (!(file instanceof File) || file.size === 0) return { ok: false, error: "Wybierz plik." };
  if (!ALLOWED_IMAGE_TYPES.includes(file.type)) return { ok: false, error: "Dozwolone formaty: JPEG, PNG, WebP." };
  if (file.size > MAX_IMAGE_BYTES) return { ok: false, error: "Plik nie może być większy niż 4 MB." };
  const loaded = await loadOwnSection(eventId, sectionKey);
  if ("error" in loaded) return { ok: false, error: loaded.error };
  const sectionId = loaded.id;

  let webp: Buffer;
  try {
    webp = await sharp(Buffer.from(await file.arrayBuffer()), { limitInputPixels: MAX_INPUT_PIXELS })
      .resize({ width: 2400, withoutEnlargement: true })
      .webp({ quality: 78 })
      .toBuffer();
  } catch {
    return { ok: false, error: "Nie udało się odczytać obrazu. Wybierz inny plik JPG, PNG lub WebP." };
  }

  const path = `${eventId}/${sectionId}/bg-${Date.now()}.webp`;
  const bucket = loaded.supabase.storage.from(STORAGE_BUCKET);
  const { error: uploadError } = await bucket.upload(path, webp, { contentType: "image/webp", upsert: false });
  if (uploadError) return { ok: false, error: "Nie udało się wgrać zdjęcia." };

  const previous = parseSectionStyle(loaded.content.style);
  const style = parseSectionStyle({ ...previous, background: "zdjecie", background_image: path });
  const { data: updated, error } = await loaded.supabase
    .from("event_sections")
    .update({ content: { ...loaded.content, style }, updated_at: new Date().toISOString() })
    .eq("id", sectionId)
    .eq("event_id", eventId)
    .select("id");
  if (error || !updated?.length) {
    await bucket.remove([path]);
    return { ok: false, error: "Nie udało się zapisać zdjęcia tła. Spróbuj ponownie." };
  }
  if (previous.background_image?.startsWith(`${eventId}/${sectionId}/`)) {
    await bucket.remove([previous.background_image]).catch(() => {});
  }
  invalidatePublicEvent(eventId);
  revalidatePath(`/admin/events/${eventId}/content`);
  return { ok: true, storage_path: path, public_url: bucket.getPublicUrl(path).data.publicUrl };
}

export async function removeSectionBackground(
  eventId: string,
  sectionKey: string,
): Promise<{ ok: boolean; error?: string }> {
  const loaded = await loadOwnSection(eventId, sectionKey);
  if ("error" in loaded) return { ok: false, error: loaded.error };
  const sectionId = loaded.id;
  const previous = parseSectionStyle(loaded.content.style);
  const { background_image, ...rest } = previous;
  const style = parseSectionStyle({ ...rest, background: previous.background === "zdjecie" ? "brak" : previous.background });
  const { error } = await loaded.supabase
    .from("event_sections")
    .update({ content: { ...loaded.content, style }, updated_at: new Date().toISOString() })
    .eq("id", sectionId)
    .eq("event_id", eventId);
  if (error) return { ok: false, error: "Nie udało się usunąć zdjęcia tła." };
  if (background_image?.startsWith(`${eventId}/${sectionId}/`)) {
    await loaded.supabase.storage.from(STORAGE_BUCKET).remove([background_image]).catch(() => {});
  }
  invalidatePublicEvent(eventId);
  revalidatePath(`/admin/events/${eventId}/content`);
  return { ok: true };
}

/** Tekst obok rejestracji (blok stały „Rejestracja i bilety”): nagłówek, treść, tytuł karty formularza. */
export async function updateRegisterIntro(
  eventId: string,
  sectionKey: string,
  input: { heading?: string; body?: string; form_title?: string },
): Promise<{ ok: boolean; error?: string }> {
  const parsed = parseRegisterIntro(input);
  const invalid = validateRegisterIntro(input);
  if (invalid) return { ok: false, error: invalid };
  const loaded = await loadOwnSection(eventId, sectionKey);
  if ("error" in loaded) return { ok: false, error: loaded.error };
  if (loaded.type !== ALWAYS_VISIBLE_BLOCK) return { ok: false, error: "Tekst obok dotyczy tylko bloku rejestracji." };

  const next: Record<string, unknown> = { ...loaded.content };
  if (parsed) next.intro = parsed;
  else delete next.intro;
  const { error } = await loaded.supabase
    .from("event_sections")
    .update({ content: next, updated_at: new Date().toISOString() })
    .eq("id", loaded.id)
    .eq("event_id", eventId);
  if (error) return { ok: false, error: "Nie udało się zapisać tekstu." };
  invalidatePublicEvent(eventId);
  revalidatePath(`/admin/events/${eventId}/content`);
  return { ok: true };
}

/** Podgląd na żywo w panelu: Markdown z niezapisanej treści sekcji → HTML (ten sam renderer co strona). */
export async function previewSectionMarkdown(
  eventId: string,
  texts: string[],
): Promise<{ ok: boolean; html?: Record<string, string>; error?: string }> {
  const event = await getOwnEvent(eventId);
  if (!event) return { ok: false, error: "Brak dostępu." };
  if (!Array.isArray(texts) || texts.length > 80) return { ok: false, error: "Za dużo tekstów." };
  const unique = [...new Set(texts.filter((t): t is string => typeof t === "string"))];
  if (unique.reduce((n, t) => n + t.length, 0) > SECTION_LIMITS.totalChars) return { ok: false, error: "Za długi tekst." };
  const html = await Promise.all(unique.map((t) => renderMarkdown(t)));
  return { ok: true, html: Object.fromEntries(unique.map((t, i) => [t, html[i]])) };
}

/**
 * Szablon strony wydarzenia: styl strony, kolejność bloków stałych i nowe sekcje (przykładowe
 * teksty ukryte, z oznaczeniem). Istniejące sekcje zostają (na końcu, przed rejestracją), chyba że
 * organizator zaznaczy ich usunięcie.
 */
export async function applyPageTemplate(
  eventId: string,
  templateKey: string,
  options: { replaceExisting?: boolean } = {},
): Promise<{ ok: boolean; error?: string; added?: number; hidden?: number }> {
  const event = await getOwnEvent(eventId);
  if (!event) return { ok: false, error: "Brak dostępu." };
  const gate = await featureGate(event.organization_id, "page_builder");
  if (!gate.ok) return { ok: false, error: gate.message };
  const template = findTemplate(templateKey);
  if (!template) return { ok: false, error: "Nieznany szablon." };

  const items = template.build({
    name: event.name,
    starts_at: event.starts_at,
    ends_at: event.ends_at,
    timezone: event.timezone,
    location: event.location,
    event_type: event.event_type,
    requires_approval: event.requires_approval,
    usesTickets: await eventUsesTickets(eventId),
  });
  const sections = items.filter((i) => i.kind === "section");
  for (const item of sections) {
    const invalid = validateSectionContent(item.type, item.content);
    if (invalid) return { ok: false, error: `Szablon zawiera niepoprawną sekcję: ${invalid}` };
  }

  const supabase = createAdminClient();

  if (options.replaceExisting) {
    const existing = (await getEventSections(eventId)).filter((r) => !isBuiltinBlock(r.type));
    if (existing.length) {
      const { error } = await supabase
        .from("event_sections")
        .delete()
        .in("id", existing.map((r) => r.id))
        .eq("event_id", eventId);
      if (error) return { ok: false, error: "Nie udało się usunąć obecnych sekcji." };
      await Promise.all(existing.map((r) => removeSectionFiles(eventId, r.id).catch(() => {})));
    }
  }

  // Nowe sekcje (pozycje ustawia niżej zapis układu).
  const { data: inserted, error: insertError } = await supabase
    .from("event_sections")
    .insert(
      sections.map((item, index) => ({
        event_id: eventId,
        type: item.type,
        position: 1000 + index,
        enabled: item.enabled,
        content: item.style ? { ...item.content, style: templateSectionStyle(item.style) } : item.content,
      })),
    )
    .select("id");
  if (insertError || !inserted || inserted.length !== sections.length) {
    return { ok: false, error: "Nie udało się dodać sekcji szablonu." };
  }

  // Kolejność: elementy szablonu, a pozostałe (zachowane) sekcje przed rejestracją.
  const layout = resolvePageLayout(await getEventSections(eventId));
  const builtinKey = (type: string) => layout.find((i) => i.kind === "builtin" && i.type === type)?.key;
  let sectionIndex = 0;
  const templateKeys = items
    .map((item) => (item.kind === "section" ? (inserted[sectionIndex++] as { id: string }).id : builtinKey(item.type)))
    .filter((k): k is string => !!k);
  const rest = layout.map((i) => i.key).filter((k) => !templateKeys.includes(k));
  const registerKey = builtinKey(ALWAYS_VISIBLE_BLOCK);
  const at = registerKey ? templateKeys.indexOf(registerKey) : -1;
  const ordered = at >= 0 ? [...templateKeys.slice(0, at), ...rest, ...templateKeys.slice(at)] : [...templateKeys, ...rest];
  const ids = await materializeLayout(eventId, ordered);
  if (!ids) return { ok: false, error: "Nie udało się zapisać układu strony." };

  // Bloki stałe z szablonu: widoczne, z wyglądem i tekstem obok rejestracji.
  for (const item of items) {
    if (item.kind !== "builtin") continue;
    const key = builtinKey(item.type);
    const id = key ? ids.get(key) : undefined;
    if (!id) continue;
    const { data: row } = await supabase.from("event_sections").select("content").eq("id", id).eq("event_id", eventId).maybeSingle();
    const content = { ...((row?.content ?? {}) as Record<string, unknown>) };
    if (item.style) content.style = parseSectionStyle({ ...parseSectionStyle(content.style), ...item.style });
    if (item.intro) content.intro = parseRegisterIntro(item.intro);
    await supabase
      .from("event_sections")
      .update({ content, enabled: true, updated_at: new Date().toISOString() })
      .eq("id", id)
      .eq("event_id", eventId);
  }

  // Styl strony z szablonu; wyróżnione słowo w nazwie zostaje.
  const current = parsePageStyle(event.page_style);
  const pageStyle = parsePageStyle({
    ...template.style,
    ...(current.hero_accent ? { hero_accent: current.hero_accent } : {}),
  });
  await supabase.from("events").update({ page_style: pageStyle, updated_at: new Date().toISOString() }).eq("id", eventId);

  invalidatePublicEvent(eventId);
  revalidatePath(`/admin/events/${eventId}/content`);
  revalidatePath(`/e/${event.slug}`, "layout");
  return { ok: true, added: sections.length, hidden: sections.filter((s) => !s.enabled).length };
}
