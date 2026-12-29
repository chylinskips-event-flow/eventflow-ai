import { buildEventApexUrl } from "@/lib/event-url";

// Link „Odwołaj rezerwację” z maila: istniejący link wejściowy /a/{token} z dopiskiem ?next=odwolaj.
// Trasa /a/{token} zapisuje token w krótkim cookie (tylko do strony odwołania) i przekierowuje na adres
// bez tokenu. Samo otwarcie linku niczego nie odwołuje (skanery poczty też otwierają linki).

/** Strona odwołania rezerwacji (podścieżka wydarzenia). */
export const CANCEL_PATH = "/odwolaj";

/** Dopisek do adresu strony po udanym odwołaniu (bez danych osoby): pokaż potwierdzenie. */
export const CANCELLED_PARAM = "odwolano";

/** Dozwolone wartości ?next= w linku wejściowym → podścieżka tego samego wydarzenia (nigdy adres z URL). */
const ACCESS_NEXT: Record<string, string> = { odwolaj: CANCEL_PATH };

/** Podścieżka z ?next=; brak albo wartość spoza listy = null (zwykłe wejście do panelu). */
export function accessNextPath(raw: string | null | undefined): string | null {
  return raw && Object.hasOwn(ACCESS_NEXT, raw) ? ACCESS_NEXT[raw] : null;
}

/** Adres do maila; działa na nowym urządzeniu i dla osób oczekujących na zatwierdzenie. */
export function buildCancelLink(slug: string, token: string, origin: string): string {
  return `${buildEventApexUrl(slug, origin)}/a/${encodeURIComponent(token)}?next=odwolaj`;
}

const CANCEL_COOKIE_MAX_AGE_SECONDS = 60 * 30;

/**
 * Cookie strony odwołania: token rezerwacji z linku w mailu. NIE jest sesją uczestnika — czyta je tylko
 * strona i akcja odwołania, więc osoba oczekująca nie wchodzi z nim do panelu.
 */
export function cancelCookieName(eventId: string): string {
  return `eventflow_cancel_${eventId.toLowerCase().replace(/[^a-z0-9-]/g, "_")}`;
}

export function cancelCookieOptions() {
  return {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax" as const,
    path: "/",
    maxAge: CANCEL_COOKIE_MAX_AGE_SECONDS,
  };
}
