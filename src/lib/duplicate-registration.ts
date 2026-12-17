import { createAdminClient } from "@/lib/supabase/admin";
import { escapeLike, requestAccessLinkForEmail } from "@/lib/access-link";
import { normalizeEmail } from "@/lib/access-link-core";

// Ponowna rejestracja tego samego adresu w TYM wydarzeniu (uczestnik oczekujący lub zatwierdzony)
// nie tworzy nowego rekordu. Zatwierdzony: działa jak „Wejdź ponownie” (te same limity i mail
// z linkiem/listą linków). Oczekujący: link do panelu jeszcze nie istnieje (wysyłamy go dopiero
// po zatwierdzeniu), więc tylko informujemy, że zgłoszenie czeka na organizatora — bez maila.
// Odrzucony uczestnik może zarejestrować się ponownie, jak dotąd.
// Zatwierdzony rekord sprzed chwili (podwójne kliknięcie, druga karta), dla którego mail
// z potwierdzeniem i linkiem jest w kolejce (email_outbox): nie wysyłamy drugiego — komunikat jak
// przy wysłanym linku. Świeży rekord bez takiego maila (import gości, API, dodanie przez
// organizatora) dostaje link jak każdy inny.

export const DUPLICATE_REGISTRATION_MESSAGE =
  "Ten adres jest już zarejestrowany na to wydarzenie. Wysłaliśmy link do Twojego panelu. Sprawdź skrzynkę (także spam).";
export const DUPLICATE_REGISTRATION_ERROR_MESSAGE =
  "Ten adres jest już zarejestrowany na to wydarzenie. Nie udało się teraz wysłać linku. Spróbuj „Wejdź ponownie” za chwilę.";
// Limit „Wejdź ponownie” wyczerpany: link poszedł w ostatnich minutach — uczciwie mówimy,
// że nowego maila teraz nie wyślemy (zamiast obiecywać wysyłkę, której nie było).
export const DUPLICATE_REGISTRATION_RATE_LIMITED_MESSAGE =
  "Ten adres jest już zarejestrowany na to wydarzenie. Teraz nie możemy wysłać linku do panelu (zbyt wiele prób). Spróbuj za kilkanaście minut przez „Wejdź ponownie”.";
export const DUPLICATE_PENDING_REGISTRATION_MESSAGE =
  "Ten adres jest już zarejestrowany na to wydarzenie, a zgłoszenie czeka na zatwierdzenie przez organizatora. Link do panelu wyślemy e-mailem po zatwierdzeniu.";

/** Nazwa unikalnego indeksu: jeden aktywny (pending/approved) uczestnik na adres w wydarzeniu. */
export const ATTENDEE_ACTIVE_EMAIL_INDEX = "attendees_event_email_active_key";

/**
 * Czy błąd zapisu do attendees to konflikt aktywnego adresu e-mail w wydarzeniu (23505 na
 * indeksie attendees_event_email_active_key) — czyli równoległa rejestracja tego samego adresu.
 * Inne unikalne kolumny attendees (tokeny, kod kontaktu) nie są tym przypadkiem.
 */
export function isActiveEmailConflict(error: { code?: string | null; message?: string | null; details?: string | null } | null | undefined): boolean {
  if (!error || error.code !== "23505") return false;
  return `${error.message ?? ""} ${error.details ?? ""}`.includes(ATTENDEE_ACTIVE_EMAIL_INDEX);
}

/** Statusy, które blokują ponowną rejestrację (bez „rejected”). */
export const ACTIVE_REGISTRATION_STATUSES = ["pending", "approved"] as const;

/**
 * Zatwierdzony rekord młodszy niż tyle ms to „świeża” rejestracja (podwójne kliknięcie, druga karta):
 * jeśli mail z potwierdzeniem i linkiem jest w kolejce, drugiego nie wysyłamy.
 */
export const RECENT_REGISTRATION_MS = 60_000;

export type ActiveRegistration = {
  status: "approved" | "pending";
  /** created_at najnowszego zatwierdzonego rekordu (null, gdy brak zatwierdzonego albo daty). */
  approvedCreatedAt: string | null;
  /** id najnowszego zatwierdzonego rekordu (null/brak, gdy nieznany). */
  approvedAttendeeId?: string | null;
};

/** Czy zatwierdzony rekord powstał przed chwilą (mniej niż RECENT_REGISTRATION_MS temu). */
export function isRecentRegistration(active: ActiveRegistration | null, now: number = Date.now()): boolean {
  if (active?.status !== "approved" || !active.approvedCreatedAt) return false;
  const createdAt = Date.parse(active.approvedCreatedAt);
  if (Number.isNaN(createdAt)) return false;
  // Data z bazy może być minimalnie „w przyszłości” względem zegara serwera — też uznajemy za świeżą.
  return now - createdAt < RECENT_REGISTRATION_MS && createdAt - now < RECENT_REGISTRATION_MS;
}

/**
 * Aktywna rejestracja adresu w wydarzeniu: status "approved", gdy jest choć jeden zatwierdzony
 * rekord, "pending", gdy są tylko oczekujące, null — brak (lub błąd sprawdzenia).
 */
export async function getActiveRegistration(eventId: string, email: string): Promise<ActiveRegistration | null> {
  const normalized = normalizeEmail(email);
  if (!normalized) return null;
  const { data, error } = await createAdminClient()
    .from("attendees")
    .select("id, status, created_at")
    .eq("event_id", eventId)
    .in("status", [...ACTIVE_REGISTRATION_STATUSES])
    .ilike("email", escapeLike(normalized));
  if (error) {
    // Awaria sprawdzenia nie blokuje rejestracji (gorszy byłby brak możliwości zapisu) —
    // podwójny zapis i tak zatrzyma unikalny indeks attendees_event_email_active_key.
    // Celowo bez TransientDbError: webhook płatności (hasActiveRegistration) też na tym polega.
    console.error("[registration] duplicate check failed:", error.code ?? "unknown");
    return null;
  }
  const rows = (data ?? []) as { id?: string | null; status: string; created_at?: string | null }[];
  const approved = rows.filter((r) => r.status === "approved");
  if (approved.length > 0) {
    const dated = approved.filter(
      (r): r is typeof r & { created_at: string } => typeof r.created_at === "string" && r.created_at !== "",
    );
    const newest = dated.reduce<(typeof dated)[number] | null>(
      (max, r) => (max === null || Date.parse(r.created_at) > Date.parse(max.created_at) ? r : max),
      null,
    );
    return {
      status: "approved",
      approvedCreatedAt: newest?.created_at ?? null,
      approvedAttendeeId: newest?.id ?? null,
    };
  }
  if (rows.some((r) => r.status === "pending")) return { status: "pending", approvedCreatedAt: null };
  return null;
}

/** Statusy wiersza email_outbox, przy których mail jest w drodze albo już wysłany. */
const CONFIRMATION_QUEUED_STATUSES = ["pending", "sending", "sent"] as const;

/**
 * Czy dla tego uczestnika mail z potwierdzeniem (z linkiem do panelu) jest w kolejce albo już
 * poszedł. Brak wiersza, brak tabeli (42P01/PGRST205) i błąd zapytania → false: wtedy wysyłamy link,
 * bo nie wiemy, czy uczestnik cokolwiek dostał.
 */
async function hasQueuedConfirmation(attendeeId: string): Promise<boolean> {
  const { data, error } = await createAdminClient()
    .from("email_outbox")
    .select("id")
    .eq("attendee_id", attendeeId)
    .eq("kind", "attendee_confirmation")
    .in("status", [...CONFIRMATION_QUEUED_STATUSES])
    .limit(1)
    .maybeSingle();
  if (error) {
    if (error.code !== "42P01" && error.code !== "PGRST205") {
      console.error("[registration] confirmation lookup failed:", error.code ?? "unknown");
    }
    return false;
  }
  return data !== null && data !== undefined;
}

/**
 * Status aktywnej rejestracji adresu w wydarzeniu: "approved", gdy jest choć jeden zatwierdzony
 * rekord, "pending", gdy są tylko oczekujące, null — brak (lub błąd sprawdzenia).
 */
export async function getActiveRegistrationStatus(
  eventId: string,
  email: string,
): Promise<"approved" | "pending" | null> {
  return (await getActiveRegistration(eventId, email))?.status ?? null;
}

export async function hasActiveRegistration(eventId: string, email: string): Promise<boolean> {
  return (await getActiveRegistrationStatus(eventId, email)) !== null;
}

/**
 * Zwraca komunikat dla uczestnika, jeśli adres jest już zarejestrowany w tym wydarzeniu
 * (i wtedy zleca wysyłkę linku), albo null — można tworzyć nowy rekord.
 * `active` — wynik getActiveRegistration pobrany wcześniej (równolegle z innymi odczytami);
 * bez niego status jest odczytywany tutaj.
 */
export async function handleDuplicateRegistration(params: {
  eventId: string;
  slug: string;
  email: string;
  headers: Headers;
  active?: ActiveRegistration | null;
}): Promise<string | null> {
  const active =
    params.active !== undefined ? params.active : await getActiveRegistration(params.eventId, params.email);
  if (active === null) return null;
  if (active.status === "pending") return DUPLICATE_PENDING_REGISTRATION_MESSAGE;
  // Rejestracja sprzed chwili, dla której mail z potwierdzeniem (z linkiem do panelu) jest
  // w kolejce albo poszedł — nie wysyłamy drugiego. Komunikat ten sam co po wysłaniu linku, więc
  // obca osoba wpisująca ten adres widzi to samo co właściciel (bez wyroczni; nie ustawiamy cookie
  // ani przekierowania). Bez potwierdzenia w kolejce (import gości itp.) — wysyłamy link.
  if (
    isRecentRegistration(active) &&
    active.approvedAttendeeId &&
    (await hasQueuedConfirmation(active.approvedAttendeeId))
  ) {
    return DUPLICATE_REGISTRATION_MESSAGE;
  }
  const result = await requestAccessLinkForEmail({
    slug: params.slug,
    email: params.email,
    headers: params.headers,
  });
  // Każdy status jawnie: „Wysłaliśmy” tylko wtedy, gdy prośba faktycznie przeszła (sent).
  // Dawniej limit, „niedostępne” czy błędny adres też kończyły się obietnicą maila.
  switch (result.status) {
    case "sent":
      return DUPLICATE_REGISTRATION_MESSAGE;
    case "rate_limited":
      return DUPLICATE_REGISTRATION_RATE_LIMITED_MESSAGE;
    default:
      return DUPLICATE_REGISTRATION_ERROR_MESSAGE;
  }
}
