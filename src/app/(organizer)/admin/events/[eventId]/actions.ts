"use server";

import { parseBadgeAvatar, requiredFieldsFromForm } from "@/lib/attendee-fields";

import { revalidatePath } from "next/cache";
import { invalidatePublicEvent } from "@/lib/public-event-tags";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { getOwnEvent, parseLines } from "@/lib/events";
import { parseDateTimeLocal, pluralizePl } from "@/lib/format";
import { slugify, validateSlug, deletedEventSlug } from "@/lib/slug";
import { checkEventSlug, recordEventSlugChange, suggestEventSlug, takenSlugMessage } from "@/lib/event-slug";
import { addDomain, removeDomain, getDomainStatus, vercelDomainsConfigured } from "@/lib/vercel-domains";
import { getEventCustomDomain } from "@/lib/custom-domain";
import { createAdminClient } from "@/lib/supabase/admin";
import { getPaidOrderCount } from "@/lib/orders";
import { featureGate, hasFeature } from "@/lib/entitlements";
import { IMAGE_SANITIZE_ERROR, IMMUTABLE_CACHE_CONTROL, PUBLIC_IMAGE_SIZES, stripImageMetadata } from "@/lib/image-sanitize";
import { ORGANIZER_IMAGE_MAX_BYTES } from "@/lib/upload-validation";
import { normalizeEventColorInput } from "@/lib/event-theme";
import { badgeBgStoragePath, eventLogoStoragePath } from "@/lib/event-assets";
import { hasNoShowColumns } from "@/lib/no-show-core";
import { parseNoShowSettings } from "@/lib/no-show-settings";

const ROOT_DOMAIN = process.env.ROOT_DOMAIN ?? "eventro.pl";
const hasVercelConfig = () => vercelDomainsConfigured();

export type EventFormState = {
  status: "idle" | "error" | "success";
  message?: string;
};

export type EventDangerState = {
  status: "idle" | "error" | "success";
  message?: string;
  blockedByPayments?: boolean;
};

export async function updateEvent(
  eventId: string,
  _prevState: EventFormState,
  formData: FormData,
): Promise<EventFormState> {
  const ownEvent = await getOwnEvent(eventId);
  if (!ownEvent) return { status: "error", message: "Event nie znaleziony." };
  const name = formData.get("name");
  const rawSlug = formData.get("slug");
  // Końcowy myślnik z wpisywania na bieżąco porządkujemy tu (slugify jest idempotentny).
  const slug = typeof rawSlug === "string" ? slugify(rawSlug) : null;
  const startsAt = formData.get("starts_at");
  const endsAt = formData.get("ends_at");
  const timezone = formData.get("timezone");
  const location = formData.get("location");
  const eventType = formData.get("event_type");
  const primaryColor = formData.get("primary_color");
  const roomNames = parseLines(formData.get("room_names"));
  const interestOptions = parseLines(formData.get("interest_options"));
  const requiresApproval = formData.get("requires_approval") === "on";
  const registrationOpen = formData.get("registration_open") === "on";
  const requiredAttendeeFields = requiredFieldsFromForm(formData);
  const normalizedColor = normalizeEventColorInput(primaryColor);
  if (normalizedColor === undefined) {
    return { status: "error", message: "Kolor akcentu musi mieć format #rrggbb." };
  }
  const gamificationEnabled = formData.get("gamification_enabled") === "on";

  const lotteryRaw = formData.get("lottery_points_per_ticket");
  let lotteryPointsPerTicket: number | null = null;
  if (typeof lotteryRaw === "string" && lotteryRaw.trim()) {
    const parsedLottery = Number(lotteryRaw);
    if (!Number.isInteger(parsedLottery) || parsedLottery < 1) {
      return {
        status: "error",
        message: "Punkty na 1 los muszą być dodatnią liczbą całkowitą.",
      };
    }
    lotteryPointsPerTicket = parsedLottery;
  }

  if (typeof name !== "string" || !name.trim()) {
    return { status: "error", message: "Podaj nazwę eventu." };
  }

  if (typeof slug !== "string") {
    return { status: "error", message: "Podaj adres URL eventu." };
  }

  // Niezmieniony adres przechodzi, nawet jeśli trafił na rozszerzoną listę zarezerwowanych.
  const slugError = validateSlug(slug, ownEvent.slug);
  if (slugError) return { status: "error", message: slugError };

  if (typeof startsAt !== "string" || !startsAt) {
    return { status: "error", message: "Podaj datę i godzinę rozpoczęcia." };
  }

  if (typeof endsAt !== "string" || !endsAt) {
    return { status: "error", message: "Podaj datę i godzinę zakończenia." };
  }

  if (typeof timezone !== "string" || !timezone) {
    return { status: "error", message: "Wybierz strefę czasową." };
  }

  const startsAtIso = parseDateTimeLocal(startsAt, timezone);
  const endsAtIso = parseDateTimeLocal(endsAt, timezone);

  if (new Date(endsAtIso).getTime() <= new Date(startsAtIso).getTime()) {
    return {
      status: "error",
      message: "Data zakończenia musi być późniejsza niż data rozpoczęcia.",
    };
  }

  // Opłata za nieobecność i dane do faktury: tylko pola obecne w formularzu i tylko gdy baza ma kolumny.
  const noShow = parseNoShowSettings(formData);
  if (!noShow.ok) return { status: "error", message: noShow.message };
  const noShowUpdate = hasNoShowColumns(ownEvent) ? noShow.update : {};

  const supabase = await createClient();

  // Odczytaj aktualny slug i status — potrzebne do ewentualnej rotacji domeny.
  const { data: currentEvent } = await supabase
    .from("events")
    .select("slug, status, organization_id, gamification_enabled, lottery_points_per_ticket")
    .eq("id", eventId)
    .maybeSingle();

  if (!currentEvent) {
    return { status: "error", message: "Event nie znaleziony." };
  }

  // Bramki planu — blokujemy tylko WŁĄCZANIE funkcji spoza planu (już włączone zostawiamy,
  // żeby zapis pozostałych pól nie przestał działać po zmianie planu).
  if (gamificationEnabled && !currentEvent.gamification_enabled) {
    const gate = await featureGate(currentEvent.organization_id, "gamification");
    if (!gate.ok) return { status: "error", message: gate.message };
  }
  if (lotteryPointsPerTicket != null && currentEvent.lottery_points_per_ticket == null) {
    const gate = await featureGate(currentEvent.organization_id, "gamification_rewards");
    if (!gate.ok) return { status: "error", message: gate.message };
  }

  // Adres jest globalnie unikalny — sprawdzamy w całej bazie (RLS widzi tylko własne wydarzenia).
  const availability = await checkEventSlug(slug, eventId).catch(() => null);
  if (availability?.status === "taken") {
    return { status: "error", message: takenSlugMessage(availability.suggestion) };
  }

  const { error } = await supabase
    .from("events")
    .update({
      name: name.trim(),
      slug,
      starts_at: startsAtIso,
      ends_at: endsAtIso,
      timezone,
      location:
        typeof location === "string" && location.trim()
          ? location.trim()
          : null,
      event_type:
        typeof eventType === "string" && eventType.trim()
          ? eventType.trim()
          : null,
      primary_color: normalizedColor,
      room_names: roomNames,
      interest_options: interestOptions.length > 0 ? interestOptions : null,
      requires_approval: requiresApproval,
      registration_open: registrationOpen,
      required_attendee_fields: requiredAttendeeFields,
      gamification_enabled: gamificationEnabled,
      lottery_points_per_ticket: lotteryPointsPerTicket,
      ...noShowUpdate,
    })
    .eq("id", eventId);

  if (error) {
    if (error.code === "23505") {
      const suggestion = await suggestEventSlug(slug, eventId).catch(() => null);
      return { status: "error", message: takenSlugMessage(suggestion) };
    }
    return {
      status: "error",
      message: "Nie udało się zapisać zmian. Spróbuj ponownie.",
    };
  }

  // Dawny adres przekierowuje na nowy (linki z maili, kody QR, posty). Adres szkicu nie był
  // nigdzie rozsyłany, więc go nie zapisujemy (i nie rezerwujemy).
  if (currentEvent.slug !== slug && currentEvent.status !== "draft") {
    await recordEventSlugChange(eventId, currentEvent.slug, slug).catch((err) =>
      console.error("[event-slug] history save failed:", err instanceof Error ? err.message : "unknown"),
    );
  }

  // Przy zmianie sluga opublikowanego eventu: zamień domeny (best-effort).
  if (
    currentEvent &&
    currentEvent.slug !== slug &&
    (currentEvent.status === "published" || currentEvent.status === "live") &&
    hasVercelConfig()
  ) {
    const oldHost = `${currentEvent.slug}.${ROOT_DOMAIN}`;
    const newHost = `${slug}.${ROOT_DOMAIN}`;
    const subdomainsAllowed = await hasFeature(currentEvent.organization_id, "subdomains");
    // Czekamy na wynik: po zwróceniu odpowiedzi funkcja serverless może zostać zatrzymana,
    // a niedokończone wywołanie Vercela przepada (subdomena bez certyfikatu). Błędy loguje addDomain.
    await Promise.all([removeDomain(oldHost), subdomainsAllowed ? addDomain(newHost) : null]);
  }

  invalidatePublicEvent(eventId);
  revalidatePath(`/admin/events/${eventId}`);
  revalidatePath(`/admin/events/${eventId}/settings`);
  return { status: "success", message: "Zapisano zmiany." };
}

export async function publishEvent(eventId: string) {
  if (!(await getOwnEvent(eventId))) throw new Error("Brak dostępu do wydarzenia.");
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("events")
    .update({ status: "published" })
    .eq("id", eventId)
    .eq("status", "draft")
    .select("id, slug, organization_id");

  if (error) {
    throw new Error(`Publish failed: ${error.message} (code: ${error.code})`);
  }

  if (!data || data.length === 0) {
    throw new Error(
      "Update affected 0 rows – sprawdź RLS lub czy event istnieje",
    );
  }

  // Zarejestruj subdomenę w Vercel. Błąd nie blokuje publikacji (addDomain go loguje i nie rzuca),
  // ale czekamy na wynik: po zwróceniu odpowiedzi funkcja serverless może zostać zatrzymana,
  // a niedokończone wywołanie przepada. Bez subdomeny w planie event działa pod /e/{slug}.
  if (
    hasVercelConfig() &&
    (await hasFeature(data[0].organization_id, "subdomains"))
  ) {
    await addDomain(`${data[0].slug}.${ROOT_DOMAIN}`);
  }

  invalidatePublicEvent(eventId);
  revalidatePath(`/admin/events/${eventId}`);
  revalidatePath(`/admin/events/${eventId}/settings`);
  revalidatePath("/admin");
}

export async function startEvent(eventId: string) {
  if (!(await getOwnEvent(eventId))) throw new Error("Brak dostępu do wydarzenia.");
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("events")
    .update({ status: "live" })
    .eq("id", eventId)
    .eq("status", "published")
    .select();

  if (error) {
    throw new Error(`Start failed: ${error.message} (code: ${error.code})`);
  }

  if (!data || data.length === 0) {
    throw new Error(
      "Update affected 0 rows – sprawdź RLS lub czy event istnieje",
    );
  }

  invalidatePublicEvent(eventId);
  revalidatePath(`/admin/events/${eventId}`);
  revalidatePath(`/admin/events/${eventId}/settings`);
  revalidatePath("/admin");
}

export async function completeEvent(eventId: string) {
  if (!(await getOwnEvent(eventId))) throw new Error("Brak dostępu do wydarzenia.");
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("events")
    .update({ status: "completed" })
    .eq("id", eventId)
    .eq("status", "live")
    .select();

  if (error) {
    throw new Error(`Complete failed: ${error.message} (code: ${error.code})`);
  }

  if (!data || data.length === 0) {
    throw new Error(
      "Update affected 0 rows – sprawdź RLS lub czy event istnieje",
    );
  }

  invalidatePublicEvent(eventId);
  revalidatePath(`/admin/events/${eventId}`);
  revalidatePath(`/admin/events/${eventId}/settings`);
  revalidatePath("/admin");
}

export async function unpublishEvent(eventId: string): Promise<EventDangerState> {
  if (!(await getOwnEvent(eventId))) return { status: "error", message: "Event nie istnieje." };
  const supabase = await createClient();

  const { data: event } = await supabase
    .from("events")
    .select("slug, status")
    .eq("id", eventId)
    .is("deleted_at", null)
    .maybeSingle();

  if (!event) return { status: "error", message: "Event nie istnieje." };
  if (event.status !== "published" && event.status !== "live") {
    return { status: "error", message: "Event nie jest opublikowany." };
  }

  const { error } = await supabase
    .from("events")
    .update({ status: "draft" })
    .eq("id", eventId)
    .in("status", ["published", "live"]);

  if (error) {
    return { status: "error", message: "Nie udało się cofnąć publikacji. Spróbuj ponownie." };
  }

  if (hasVercelConfig()) {
    const host = `${event.slug}.${ROOT_DOMAIN}`;
    // Czekamy (jak przy publikacji), żeby zdjęcie domeny nie przepadło i nie zajmowało limitu projektu.
    await removeDomain(host);
  }

  invalidatePublicEvent(eventId);
  revalidatePath(`/admin/events/${eventId}`);
  revalidatePath(`/admin/events/${eventId}/settings`);
  revalidatePath("/admin");
  return { status: "success" };
}

export async function softDeleteEvent(
  eventId: string,
  confirmedName: string,
): Promise<EventDangerState> {
  if (!(await getOwnEvent(eventId))) return { status: "error", message: "Event nie istnieje." };
  const supabase = await createClient();

  const { data: event } = await supabase
    .from("events")
    .select("slug, status, name")
    .eq("id", eventId)
    .is("deleted_at", null)
    .maybeSingle();

  if (!event) return { status: "error", message: "Event nie istnieje." };

  if (confirmedName.trim() !== event.name) {
    return { status: "error", message: "Wpisana nazwa nie pasuje do nazwy eventu." };
  }

  // Block if paid orders exist — financial records must not be lost.
  const paidCount = await getPaidOrderCount(eventId);
  if (paidCount > 0) {
    return {
      status: "error",
      blockedByPayments: true,
      message: `Ten event ma ${paidCount} ${pluralizePl(paidCount, ["opłacone zamówienie", "opłacone zamówienia", "opłaconych zamówień"])}, więc nie można go usunąć. Najpierw obsłuż zwroty lub skontaktuj się z supportem.`,
    };
  }

  // Adres usuniętego wydarzenia zwalniamy (dopisek z id), żeby tę samą nazwę i adres
  // można było użyć w nowym wydarzeniu. Dawne adresy z historii przekierowań też.
  const { error } = await supabase
    .from("events")
    .update({ deleted_at: new Date().toISOString(), slug: deletedEventSlug(event.slug, eventId) })
    .eq("id", eventId);

  if (error) {
    console.error("[events/delete] update failed", JSON.stringify({ code: error.code, message: error.message }));
    return { status: "error", message: "Nie udało się usunąć eventu. Spróbuj ponownie." };
  }
  await createAdminClient().from("event_slug_history").delete().eq("event_id", eventId);

  if (
    hasVercelConfig() &&
    (event.status === "published" || event.status === "live")
  ) {
    const host = `${event.slug}.${ROOT_DOMAIN}`;
    await removeDomain(host);
  }

  // Własna domena usuniętego wydarzenia: odpinamy z projektu Vercel i z bazy
  // (do tego czasu middleware i tak zwraca na niej 404).
  const customDomain = await getEventCustomDomain(eventId);
  if (customDomain) {
    if (hasVercelConfig()) {
      const removed = await removeDomain(customDomain.domain).catch(() => ({ ok: false as const }));
      if (!removed.ok) console.error(`[custom-domain] removeDomain(${customDomain.domain}) after delete failed`);
    }
    await createAdminClient().from("event_custom_domains").delete().eq("event_id", eventId);
  }

  invalidatePublicEvent(eventId);
  revalidatePath("/admin");
  redirect("/admin");
}

/** Ponawia rejestrację subdomeny — wywoływane z widgetu statusu w panelu. */
export async function retrySubdomain(
  eventId: string,
): Promise<"active" | "activating" | "error"> {
  if (!(await getOwnEvent(eventId))) return "error";
  const supabase = await createClient();
  const { data: event } = await supabase
    .from("events")
    .select("slug, organization_id, status")
    .eq("id", eventId)
    .maybeSingle();

  if (!event) return "error";
  // Subdomena tylko dla opublikowanego wydarzenia (jak przy publikacji).
  if (event.status !== "published" && event.status !== "live") return "error";
  if (!(await hasFeature(event.organization_id, "subdomains"))) return "error";
  if (!hasVercelConfig()) return "error";

  const host = `${event.slug}.${ROOT_DOMAIN}`;
  const addResult = await addDomain(host);
  if (!addResult.ok) return "error";

  const status = await getDomainStatus(host);
  // Dodanie „udane”, a domeny dalej nie ma w projekcie (np. zajęta przez inny projekt) — to błąd, nie aktywacja.
  if (!status || status === "missing") return "error";
  // Świeżo dodana: certyfikat dopiero się wystawia, więc „aktywuje się”; kolejne wejście potwierdzi „aktywna”.
  if (!addResult.alreadyExists) return "activating";
  return status.verified ? "active" : "activating";
}

const ALLOWED_LOGO_TYPES = ["image/jpeg", "image/png", "image/webp"];
const MAX_LOGO_SIZE_BYTES = ORGANIZER_IMAGE_MAX_BYTES;

export async function uploadEventLogo(
  eventId: string,
  _prevState: EventFormState,
  formData: FormData,
): Promise<EventFormState> {
  const current = await getOwnEvent(eventId);
  if (!current) return { status: "error", message: "Event nie znaleziony." };
  const file = formData.get("logo");

  if (!(file instanceof File) || file.size === 0) {
    return { status: "error", message: "Wybierz plik logo." };
  }

  if (!ALLOWED_LOGO_TYPES.includes(file.type)) {
    return {
      status: "error",
      message: "Logo musi być w formacie JPEG, PNG lub WebP.",
    };
  }

  if (file.size > MAX_LOGO_SIZE_BYTES) {
    return {
      status: "error",
      message: "Logo nie może być większe niż 4 MB.",
    };
  }

  // Publiczny bucket: zapisujemy kopię bez metadanych (EXIF/GPS), zmniejszoną do rozmiaru logo.
  const clean = await stripImageMetadata(file, file.type, PUBLIC_IMAGE_SIZES.logo);
  if (!clean) return { status: "error", message: IMAGE_SANITIZE_ERROR };

  const supabase = await createClient();
  const path = `${eventId}/logo-${Date.now()}.${clean.ext}`;

  const { error: uploadError } = await supabase.storage
    .from("event-logos")
    .upload(path, clean.body, { contentType: clean.contentType, upsert: true, cacheControl: IMMUTABLE_CACHE_CONTROL });

  if (uploadError) {
    return {
      status: "error",
      message: "Nie udało się wgrać logo. Spróbuj ponownie.",
    };
  }

  const {
    data: { publicUrl },
  } = supabase.storage.from("event-logos").getPublicUrl(path);

  const { error } = await supabase
    .from("events")
    .update({ logo_url: publicUrl })
    .eq("id", eventId);

  if (error) {
    return {
      status: "error",
      message: "Nie udało się zapisać logo. Spróbuj ponownie.",
    };
  }

  // Poprzednie logo nie jest już nigdzie używane — sprzątamy plik (błąd nie cofa zapisu).
  const previousPath = eventLogoStoragePath(eventId, current.logo_url);
  if (previousPath && previousPath !== path) {
    const { error: removeError } = await supabase.storage.from("event-logos").remove([previousPath]);
    if (removeError) console.error("[logo] remove previous file failed:", removeError.message);
  }

  invalidatePublicEvent(eventId);
  revalidatePath(`/admin/events/${eventId}`);
  revalidatePath(`/admin/events/${eventId}/settings`);
  return { status: "success", message: "Logo zapisane." };
}

export async function uploadEventBadgeBg(
  eventId: string,
  _prevState: EventFormState,
  formData: FormData,
): Promise<EventFormState> {
  const current = await getOwnEvent(eventId);
  if (!current) return { status: "error", message: "Event nie znaleziony." };
  const file = formData.get("badge_bg");

  if (!(file instanceof File) || file.size === 0) {
    return { status: "error", message: "Wybierz plik tła." };
  }

  if (!ALLOWED_LOGO_TYPES.includes(file.type)) {
    return {
      status: "error",
      message: "Tło musi być w formacie JPEG, PNG lub WebP.",
    };
  }

  if (file.size > MAX_LOGO_SIZE_BYTES) {
    return {
      status: "error",
      message: "Plik tła nie może być większy niż 4 MB.",
    };
  }

  const supabase = await createClient();
  const { data: ownEvent } = await supabase
    .from("events")
    .select("organization_id")
    .eq("id", eventId)
    .maybeSingle();
  if (!ownEvent) return { status: "error", message: "Event nie znaleziony." };
  const gate = await featureGate(ownEvent.organization_id, "badges");
  if (!gate.ok) return { status: "error", message: gate.message };
  // Publiczny bucket: zapisujemy kopię bez metadanych (EXIF/GPS), zmniejszoną do rozmiaru do druku.
  const clean = await stripImageMetadata(file, file.type, PUBLIC_IMAGE_SIZES.badgeBackground);
  if (!clean) return { status: "error", message: IMAGE_SANITIZE_ERROR };
  const storagePath = `${eventId}/badge-bg-${Date.now()}.${clean.ext}`;

  const { error: uploadError } = await supabase.storage
    .from("event-logos")
    .upload(storagePath, clean.body, { contentType: clean.contentType, upsert: true, cacheControl: IMMUTABLE_CACHE_CONTROL });

  if (uploadError) {
    return {
      status: "error",
      message: "Nie udało się wgrać tła. Spróbuj ponownie.",
    };
  }

  const {
    data: { publicUrl },
  } = supabase.storage.from("event-logos").getPublicUrl(storagePath);

  const { error } = await supabase
    .from("events")
    .update({ badge_bg_url: publicUrl })
    .eq("id", eventId);

  if (error) {
    return {
      status: "error",
      message: "Nie udało się zapisać tła. Spróbuj ponownie.",
    };
  }

  // Poprzednie tło nie jest już nigdzie używane — sprzątamy plik (błąd nie cofa zapisu).
  const previousPath = badgeBgStoragePath(eventId, current.badge_bg_url ?? null);
  if (previousPath && previousPath !== storagePath) {
    const { error: removeError } = await supabase.storage.from("event-logos").remove([previousPath]);
    if (removeError) console.error("[badge-bg] remove previous file failed:", removeError.message);
  }

  invalidatePublicEvent(eventId);
  revalidatePath(`/admin/events/${eventId}`);
  revalidatePath(`/admin/events/${eventId}/settings`);
  return { status: "success", message: "Tło identyfikatora zapisane." };
}

/**
 * Usuwa własne tło identyfikatora: identyfikatory wracają do paska w kolorze akcentu.
 * Bez bramki planu — wyłączenie tła ma działać także po zmianie planu.
 */
export async function removeEventBadgeBg(eventId: string): Promise<EventFormState> {
  const event = await getOwnEvent(eventId);
  if (!event) return { status: "error", message: "Event nie znaleziony." };
  if (!event.badge_bg_url) return { status: "success", message: "Identyfikatory nie mają własnego tła." };

  const supabase = await createClient();
  const { error } = await supabase.from("events").update({ badge_bg_url: null }).eq("id", eventId);
  if (error) return { status: "error", message: "Nie udało się usunąć tła. Spróbuj ponownie." };

  // Plik sprzątamy po zapisie; nieudane usunięcie z bucketu nie cofa zmiany.
  const path = badgeBgStoragePath(eventId, event.badge_bg_url);
  if (path) {
    const { error: removeError } = await supabase.storage.from("event-logos").remove([path]);
    if (removeError) console.error("[badge-bg] remove file failed:", removeError.message);
  }

  invalidatePublicEvent(eventId);
  revalidatePath(`/admin/events/${eventId}`);
  revalidatePath(`/admin/events/${eventId}/settings`);
  return { status: "success", message: "Tło usunięte. Identyfikatory znów mają pasek w kolorze akcentu." };
}

/** Usuwa logo wydarzenia: strona i identyfikatory wracają do wersji bez logo (inicjały / sama nazwa). */
export async function removeEventLogo(eventId: string): Promise<EventFormState> {
  const event = await getOwnEvent(eventId);
  if (!event) return { status: "error", message: "Event nie znaleziony." };
  if (!event.logo_url) return { status: "success", message: "Wydarzenie nie ma logo." };

  const supabase = await createClient();
  const { error } = await supabase.from("events").update({ logo_url: null }).eq("id", eventId);
  if (error) return { status: "error", message: "Nie udało się usunąć logo. Spróbuj ponownie." };

  // Plik sprzątamy po zapisie; nieudane usunięcie z bucketu nie cofa zmiany.
  const path = eventLogoStoragePath(eventId, event.logo_url);
  if (path) {
    const { error: removeError } = await supabase.storage.from("event-logos").remove([path]);
    if (removeError) console.error("[logo] remove file failed:", removeError.message);
  }

  invalidatePublicEvent(eventId);
  revalidatePath(`/admin/events/${eventId}`);
  revalidatePath(`/admin/events/${eventId}/settings`);
  return { status: "success", message: "Logo usunięte." };
}

/** Co drukować w kółku na identyfikatorze: zdjęcie lub inicjały / tylko zdjęcie / nic. */
export async function setEventBadgeAvatar(eventId: string, value: string): Promise<EventFormState> {
  const event = await getOwnEvent(eventId);
  if (!event) return { status: "error", message: "Event nie znaleziony." };
  const mode = parseBadgeAvatar(value);
  if (mode !== value) return { status: "error", message: "Nieprawidłowa opcja." };

  const supabase = await createClient();
  const { error } = await supabase.from("events").update({ badge_avatar: mode }).eq("id", eventId);
  if (error) return { status: "error", message: "Nie udało się zapisać. Spróbuj ponownie." };
  invalidatePublicEvent(eventId);
  revalidatePath(`/admin/events/${eventId}/settings`);
  return { status: "success", message: "Zapisano." };
}
