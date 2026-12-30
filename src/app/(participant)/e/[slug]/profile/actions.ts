"use server";

import { getEventBySlugForRegistration } from "@/lib/events";
import { missingFieldMessage, missingRequiredFields, parseRequiredFields, profileFromForm } from "@/lib/attendee-fields";

import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import {
  getCurrentAttendee,
  clearAttendeeSession,
} from "@/lib/attendee-session";
import { getOrigin } from "@/lib/request-origin";
import { buildEventInternalPath } from "@/lib/event-url";
import { createAdminClient } from "@/lib/supabase/admin";
import { checkProfileQuestProgress } from "@/lib/gamification";
import { AVATAR_BUCKET, ownedAvatarPath } from "@/lib/avatar-storage";
import { deleteAttendeeCompletely } from "@/lib/attendee-deletion";
import { IMAGE_SANITIZE_ERROR, PUBLIC_IMAGE_SIZES, stripImageMetadata } from "@/lib/image-sanitize";
import { getDeletionEffect } from "@/lib/registration-terms";
import { isTransientDbError, TRANSIENT_MESSAGE } from "@/lib/db-errors";

const DELETION_BLOCKED =
  "Nie możesz teraz samodzielnie usunąć danych: minął termin bezpłatnego odwołania rezerwacji i organizator może ich potrzebować do rozliczenia opłaty za nieobecność. W sprawie usunięcia danych napisz do organizatora.";

const SESSION_EXPIRED = "Sesja wygasła. Odśwież stronę.";

/**
 * Chwilowy błąd bazy (np. getCurrentAttendee pod obciążeniem) → „spróbuj ponownie”,
 * a NIE „Sesja wygasła”. Każdy inny wyjątek (w tym redirect()) leci dalej.
 */
function transientState(e: unknown): { status: "error"; message: string; retryable: true } {
  if (!isTransientDbError(e)) throw e;
  console.error(`[profile] ${e.message}`);
  return { status: "error", message: TRANSIENT_MESSAGE, retryable: true };
}

export type NetworkingVisibilityResult = { ok: true } | { ok: false; message: string; retryable?: boolean };

/**
 * Przełącza widoczność uczestnika na liście networkingowej.
 *
 * BEZPIECZEŃSTWO: tożsamość ustalana WYŁĄCZNIE przez getCurrentAttendee(slug)
 * z cookie — parametr `slug` służy tylko do zawężenia eventu i rewalidacji
 * ścieżek. attendee.id nigdy nie przechodzi przez granicę klient→serwer, więc
 * nie da się przełączyć cudzego profilu podmieniając argument.
 */
export async function updateNetworkingVisibility(
  slug: string,
  visible: boolean,
): Promise<NetworkingVisibilityResult> {
  // Nigdy nie rzuca do klienta — przełącznik woła akcję w tle. Wynik mówi, czy zapis się udał.
  let attendee;
  try {
    attendee = await getCurrentAttendee(slug);
  } catch (e) {
    const state = transientState(e);
    return { ok: false, message: state.message, retryable: true };
  }

  if (!attendee) {
    return { ok: false, message: SESSION_EXPIRED };
  }

  const supabase = createAdminClient();
  const { error } = await supabase
    .from("attendees")
    .update({ networking_visible: visible })
    .eq("id", attendee.id);

  if (error) {
    // Bez udawania sukcesu: logujemy sam kod, uczestnik dostaje komunikat.
    console.error(`[profile] networking visibility update failed: ${error.code ?? ""}`);
    return { ok: false, message: "Nie udało się zapisać zmiany. Spróbuj ponownie.", retryable: true };
  }

  revalidatePath(`/e/${slug}/attendees`);
  revalidatePath(`/e/${slug}/profile`);
  return { ok: true };
}

export type UpdateProfileState = {
  status: "idle" | "success" | "error";
  message?: string;
  /** Chwilowy problem z bazą — warto spróbować ponownie za chwilę. */
  retryable?: boolean;
};

const LOOKING_FOR_MAX = 200;

/**
 * Aktualizuje profil networkingowy zalogowanego uczestnika.
 *
 * BEZPIECZEŃSTWO: tożsamość WYŁĄCZNIE z getCurrentAttendee(slug) (cookie).
 * UPDATE obejmuje tylko pola profilu networkingowego — NIGDY first_name,
 * last_name ani email (dane osobowe zmienia organizator).
 */
export async function updateAttendeeProfile(
  slug: string,
  formData: FormData,
): Promise<UpdateProfileState> {
  try {
    return await updateAttendeeProfileImpl(slug, formData);
  } catch (e) {
    return transientState(e);
  }
}

async function updateAttendeeProfileImpl(
  slug: string,
  formData: FormData,
): Promise<UpdateProfileState> {
  const attendee = await getCurrentAttendee(slug);
  if (!attendee) {
    return { status: "error", message: SESSION_EXPIRED };
  }

  const lookingForRaw = formData.get("looking_for");
  const lookingFor =
    typeof lookingForRaw === "string" ? lookingForRaw.trim() : "";
  if (lookingFor.length > LOOKING_FOR_MAX) {
    return {
      status: "error",
      message: `„Czego szukasz" może mieć maksymalnie ${LOOKING_FOR_MAX} znaków.`,
    };
  }

  // Przycięte pola z limitami długości, cel tylko z listy, zainteresowania bez pustych.
  const values = profileFromForm(formData);
  const event = await getEventBySlugForRegistration(slug);
  const missing = missingFieldMessage(missingRequiredFields(parseRequiredFields(event?.required_attendee_fields), values));
  if (missing) return { status: "error", message: missing };

  const supabase = createAdminClient();
  const { error } = await supabase
    .from("attendees")
    .update({
      ...values,
      looking_for: lookingFor.length > 0 ? lookingFor : null,
    })
    .eq("id", attendee.id);

  if (error) {
    return {
      status: "error",
      message: "Nie udało się zapisać zmian. Spróbuj ponownie.",
    };
  }

  revalidatePath(`/e/${slug}/profile`);
  revalidatePath(`/e/${slug}/attendees`);

  // Quest profile_complete — no-op gdy gamification off lub quest brak/zaliczony
  try {
    await checkProfileQuestProgress(attendee.id, attendee.event_id);
  } catch (err) {
    console.error("[quest] profile hook error:", err);
  }

  return { status: "success", message: "Zapisano ✓" };
}

export type AvatarActionState = {
  status: "idle" | "success" | "error";
  message?: string;
  avatarUrl?: string | null;
  /** Chwilowy problem z bazą — warto spróbować ponownie za chwilę. */
  retryable?: boolean;
};

const MAX_AVATAR_SIZE_BYTES = 2 * 1024 * 1024; // 2MB
const EXT_BY_TYPE: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
};

/**
 * Upload avatara uczestnika.
 *
 * BEZPIECZEŃSTWO: tożsamość WYŁĄCZNIE z getCurrentAttendee(slug). Storage przez
 * service_role (bucket nie ma polityki zapisu dla anon/authenticated —
 * uczestnik nie ma sesji auth). Ścieżka "<event_id>/<attendee_id>.<ext>"
 * budowana z danych serwerowych, nie z klienta.
 */
export async function uploadAttendeeAvatar(
  slug: string,
  formData: FormData,
): Promise<AvatarActionState> {
  try {
    return await uploadAttendeeAvatarImpl(slug, formData);
  } catch (e) {
    return transientState(e);
  }
}

async function uploadAttendeeAvatarImpl(
  slug: string,
  formData: FormData,
): Promise<AvatarActionState> {
  const attendee = await getCurrentAttendee(slug);
  if (!attendee) {
    return { status: "error", message: SESSION_EXPIRED };
  }

  const file = formData.get("avatar");
  if (!(file instanceof File) || file.size === 0) {
    return { status: "error", message: "Wybierz plik ze zdjęciem." };
  }

  const ext = EXT_BY_TYPE[file.type];
  if (!ext) {
    return {
      status: "error",
      message: "Zdjęcie musi być w formacie JPG, PNG lub WebP.",
    };
  }

  if (file.size > MAX_AVATAR_SIZE_BYTES) {
    return { status: "error", message: "Zdjęcie nie może być większe niż 2MB." };
  }

  // Publiczny bucket: zapisujemy kopię bez metadanych (EXIF/GPS).
  // Awatar wyświetlany jest małym kółkiem: zmniejszamy oryginał (ścieżka stała + upsert,
  // więc bez długiego cacheControl — świeżość zapewnia ?v= w adresie).
  const clean = await stripImageMetadata(file, file.type, PUBLIC_IMAGE_SIZES.logo);
  if (!clean) return { status: "error", message: IMAGE_SANITIZE_ERROR };

  const supabase = createAdminClient();
  const path = `${attendee.event_id}/${attendee.id}.${ext}`;

  const { error: uploadError } = await supabase.storage
    .from(AVATAR_BUCKET)
    .upload(path, clean.body, { contentType: clean.contentType, upsert: true });

  if (uploadError) {
    return {
      status: "error",
      message: "Nie udało się wgrać zdjęcia. Spróbuj ponownie.",
    };
  }

  // Sprzątamy poprzedni plik, jeśli miał inne rozszerzenie (png -> webp) —
  // inaczej zostałby osierocony w bucketcie. Tylko plik tego uczestnika.
  if (attendee.avatar_url) {
    const oldPath = ownedAvatarPath(attendee.avatar_url, attendee.event_id, attendee.id);
    if (oldPath && oldPath !== path) {
      await supabase.storage.from(AVATAR_BUCKET).remove([oldPath]);
    }
  }

  const {
    data: { publicUrl },
  } = supabase.storage.from(AVATAR_BUCKET).getPublicUrl(path);
  // Cache-busting: nadpisanie tej samej ścieżki inaczej pokazałoby stary
  // obrazek z cache przeglądarki/CDN.
  const avatarUrl = `${publicUrl}?v=${Date.now()}`;

  const { error } = await supabase
    .from("attendees")
    .update({ avatar_url: avatarUrl })
    .eq("id", attendee.id);

  if (error) {
    return {
      status: "error",
      message: "Nie udało się zapisać zdjęcia. Spróbuj ponownie.",
    };
  }

  revalidatePath(`/e/${slug}/profile`);
  revalidatePath(`/e/${slug}/attendees`);
  return { status: "success", message: "Zapisano ✓", avatarUrl };
}

/**
 * Usunięcie avatara: plik z bucketa + avatar_url = NULL. Tożsamość z cookie,
 * storage przez service_role.
 */
export async function removeAttendeeAvatar(
  slug: string,
): Promise<AvatarActionState> {
  try {
    return await removeAttendeeAvatarImpl(slug);
  } catch (e) {
    return transientState(e);
  }
}

async function removeAttendeeAvatarImpl(
  slug: string,
): Promise<AvatarActionState> {
  const attendee = await getCurrentAttendee(slug);
  if (!attendee) {
    return { status: "error", message: SESSION_EXPIRED };
  }

  const supabase = createAdminClient();

  if (attendee.avatar_url) {
    // Tylko plik tego uczestnika ("<event_id>/<id>.<ext>").
    const path = ownedAvatarPath(attendee.avatar_url, attendee.event_id, attendee.id);
    if (path) {
      await supabase.storage.from(AVATAR_BUCKET).remove([path]);
    }
  }

  const { error } = await supabase
    .from("attendees")
    .update({ avatar_url: null })
    .eq("id", attendee.id);

  if (error) {
    return {
      status: "error",
      message: "Nie udało się usunąć zdjęcia. Spróbuj ponownie.",
    };
  }

  revalidatePath(`/e/${slug}/profile`);
  revalidatePath(`/e/${slug}/attendees`);
  return { status: "success", message: "Zdjęcie usunięte.", avatarUrl: null };
}

/**
 * Samoobsługowe usunięcie WSZYSTKICH danych uczestnika (RODO: prawo do
 * usunięcia). Tożsamość WYŁĄCZNIE z getCurrentAttendee(slug) (cookie) — nikt
 * nie usunie cudzych danych podmieniając parametr.
 *
 * Po usunięciu czyścimy cookie tokenu (tą samą ścieżką, którą był ustawiony)
 * i przekierowujemy na stronę eventu z ?deleted=1 → jednorazowy baner.
 *
 * Nierozliczona opłata za nieobecność po terminie odwołania wstrzymuje usunięcie (kasowałoby też
 * zaakceptowane warunki i dane do faktury); organizator nadal może usunąć dane z panelu.
 */
export async function deleteMyAttendeeData(slug: string): Promise<{ error: string }> {
  const origin = getOrigin(await headers());
  let attendee;
  let blocked = false;
  try {
    attendee = await getCurrentAttendee(slug);
    const event = attendee ? await getEventBySlugForRegistration(slug) : null;
    if (attendee && event) blocked = (await getDeletionEffect(event, attendee)) === "blocked";
  } catch (e) {
    // Chwilowy błąd bazy ≠ brak sesji: nie przekierowujemy, tylko zwracamy komunikat (zwracamy, bo
    // treść rzuconego błędu Next w produkcji zastępuje ogólnym tekstem).
    if (!isTransientDbError(e)) throw e;
    console.error(`[profile] ${e.message}`);
    return { error: TRANSIENT_MESSAGE };
  }
  if (!attendee) {
    redirect(buildEventInternalPath(slug, "", origin) || "/");
  }

  if (blocked) return { error: DELETION_BLOCKED };

  const { error } = await deleteAttendeeCompletely(attendee.id);
  if (error) {
    // Nie czyścimy cookie ani nie przekierowujemy z ?deleted=1, jeśli kasowanie
    // nie doszło do skutku — inaczej zakomunikowalibyśmy sukces mimo porażki.
    return { error: "Nie udało się usunąć danych. Spróbuj ponownie." };
  }

  await clearAttendeeSession(attendee.event_id, attendee.qr_code_token);

  const eventRoot = buildEventInternalPath(slug, "", origin) || "/";
  redirect(`${eventRoot}?deleted=1`);
}
