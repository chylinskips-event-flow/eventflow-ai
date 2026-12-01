"use server";

import { revalidatePath } from "next/cache";
import { createAdminClient } from "@/lib/supabase/admin";
import { getOwnEvent } from "@/lib/events";
import {
  type SectionType,
  validateSectionContent,
  defaultContent,
  getEventSections,
} from "@/lib/event-sections";
import sharp from "sharp";
import { featureGate } from "@/lib/entitlements";
import { ORGANIZER_IMAGE_MAX_BYTES } from "@/lib/upload-validation";
import { MAX_INPUT_PIXELS } from "@/lib/gallery-core";

const STORAGE_BUCKET = "event-sections";
const MAX_IMAGE_BYTES = ORGANIZER_IMAGE_MAX_BYTES;
const ALLOWED_IMAGE_TYPES = ["image/jpeg", "image/png", "image/webp"];

export async function createEventSection(
  eventId: string,
  type: SectionType,
): Promise<{ ok: boolean; error?: string }> {
  const event = await getOwnEvent(eventId);
  if (!event) return { ok: false, error: "Brak dostępu." };
  const gate = await featureGate(event.organization_id, "page_builder");
  if (!gate.ok) return { ok: false, error: gate.message };
  if (type === "galeria") {
    const galleryGate = await featureGate(event.organization_id, "photo_gallery");
    if (!galleryGate.ok) return { ok: false, error: galleryGate.message };
  }

  const existing = await getEventSections(eventId);
  const maxPos = existing.reduce((m, s) => Math.max(m, s.position), -1);

  const supabase = createAdminClient();
  const { error } = await supabase.from("event_sections").insert({
    event_id: eventId,
    type,
    position: maxPos + 1,
    enabled: true,
    content: defaultContent(type),
  });

  if (error) return { ok: false, error: "Nie udało się dodać sekcji." };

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

  // Zdjęcia galerii zmieniają tylko uploadGaleriaImage/removeGaleriaImage. Formularz nagłówka
  // może wysłać migawkę sprzed wgrania zdjęć, więc listę bierzemy z bazy, żeby jej nie nadpisać.
  if (section.type === "galeria") {
    const stored = section.content as Record<string, unknown> | null;
    content = { ...content, images: Array.isArray(stored?.images) ? stored.images : [] };
  }

  const validationError = validateSectionContent(section.type as SectionType, content);
  if (validationError) return { ok: false, error: validationError };

  const { error } = await supabase
    .from("event_sections")
    .update({ content, updated_at: new Date().toISOString() })
    .eq("id", sectionId)
    .eq("event_id", eventId);

  if (error) return { ok: false, error: "Nie udało się zapisać sekcji." };

  revalidatePath(`/admin/events/${eventId}/content`);
  return { ok: true };
}

export async function toggleEventSection(
  eventId: string,
  sectionId: string,
  enabled: boolean,
): Promise<{ ok: boolean; error?: string }> {
  const event = await getOwnEvent(eventId);
  if (!event) return { ok: false, error: "Brak dostępu." };

  const supabase = createAdminClient();
  const { data, error } = await supabase
    .from("event_sections")
    .update({ enabled, updated_at: new Date().toISOString() })
    .eq("id", sectionId)
    .eq("event_id", eventId)
    .select("id");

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
    .select("id, type");

  revalidatePath(`/admin/events/${eventId}/content`);
  if (error || !data?.length) return { ok: false, error: "Nie udało się usunąć sekcji." };

  // Pliki galerii leżą pod {eventId}/{sectionId}/ — sprzątamy je po usunięciu sekcji (best-effort).
  if (data[0].type === "galeria") {
    await removeSectionFiles(eventId, sectionId).catch(() => {});
  }
  return { ok: true };
}

async function removeSectionFiles(eventId: string, sectionId: string): Promise<void> {
  const supabase = createAdminClient();
  const prefix = `${eventId}/${sectionId}`;
  const { data: files } = await supabase.storage.from(STORAGE_BUCKET).list(prefix, { limit: 1000 });
  const paths = (files ?? []).map((f) => `${prefix}/${f.name}`);
  if (paths.length > 0) await supabase.storage.from(STORAGE_BUCKET).remove(paths);
}

export async function reorderEventSections(
  eventId: string,
  orderedIds: string[],
): Promise<{ ok: boolean; error?: string }> {
  const event = await getOwnEvent(eventId);
  if (!event) return { ok: false, error: "Brak dostępu." };

  const supabase = createAdminClient();
  // Verify all sections belong to this event before updating
  const { data: existing } = await supabase
    .from("event_sections")
    .select("id")
    .eq("event_id", eventId);
  const ownedIds = new Set((existing ?? []).map((s: { id: string }) => s.id));
  const safeIds = orderedIds.filter((id) => ownedIds.has(id));

  const results = await Promise.all(
    safeIds.map((id, index) =>
      supabase
        .from("event_sections")
        .update({ position: index, updated_at: new Date().toISOString() })
        .eq("id", id)
        .eq("event_id", eventId),
    ),
  );

  revalidatePath(`/admin/events/${eventId}/content`);
  if (results.some((r) => r.error)) return { ok: false, error: "Nie udało się zapisać kolejności sekcji." };
  return { ok: true };
}

export async function uploadGaleriaImage(
  eventId: string,
  sectionId: string,
  formData: FormData,
): Promise<{ ok: boolean; error?: string; storage_path?: string; public_url?: string }> {
  const event = await getOwnEvent(eventId);
  if (!event) return { ok: false, error: "Brak dostępu." };
  const gate = await featureGate(event.organization_id, "photo_gallery");
  if (!gate.ok) return { ok: false, error: gate.message };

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
    .select("content")
    .eq("id", sectionId)
    .eq("event_id", eventId)
    .maybeSingle();

  if (!section) return { ok: false, error: "Sekcja nie istnieje." };

  // Uszkodzony albo nie-obrazowy plik (mimo poprawnego typu) → czytelny komunikat zamiast wyjątku.
  let webpBuffer: Buffer;
  try {
    const buffer = Buffer.from(await file.arrayBuffer());
    webpBuffer = await sharp(buffer, { limitInputPixels: MAX_INPUT_PIXELS })
      .resize({ width: 1920, withoutEnlargement: true })
      .webp({ quality: 80 })
      .toBuffer();
  } catch {
    return { ok: false, error: "Nie udało się odczytać obrazu. Plik może być uszkodzony — wybierz inny plik JPG, PNG lub WebP." };
  }

  const path = `${eventId}/${sectionId}/${Date.now()}.webp`;

  const { error: uploadError } = await supabase.storage
    .from(STORAGE_BUCKET)
    .upload(path, webpBuffer, { contentType: "image/webp", upsert: false });

  if (uploadError) return { ok: false, error: "Nie udało się wgrać zdjęcia." };

  const { data: { publicUrl } } = supabase.storage
    .from(STORAGE_BUCKET)
    .getPublicUrl(path);

  const existingImages = Array.isArray((section.content as Record<string, unknown>)?.images)
    ? ((section.content as Record<string, unknown>).images as { storage_path: string; alt?: string }[])
    : [];

  const { data: updated, error: updateError } = await supabase
    .from("event_sections")
    .update({
      content: { ...(section.content as Record<string, unknown>), images: [...existingImages, { storage_path: path, alt: "" }] },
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

  revalidatePath(`/admin/events/${eventId}/content`);
  return { ok: true };
}
