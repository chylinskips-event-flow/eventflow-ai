// Synchronizacja stanowisk obsługi (recepcja, posiłki, dodatkowe wejścia) — część bezpieczna dla
// komponentów klienckich. Stan obecności idzie zwykłym żądaniem do trasy /api/staff-presence,
// a NIE akcją serwera: Next wykonuje akcje serwera po kolei, więc odpytywanie co 20 s blokowałoby
// skan albo przycisk „Zamelduj” do czasu swojej odpowiedzi.

export const STAFF_PRESENCE_URL = "/api/staff-presence";

/**
 * Trasa obecności dla linków obsługi (token), względna do ścieżki wydarzenia. Pod subdomeną i własną
 * domeną wydarzenia middleware przepisuje każdą ścieżkę na /e/{slug}/…, więc /api/… tam nie istnieje.
 */
export function eventStaffPresenceUrl(eventBasePath: string): string {
  return `${eventBasePath}/staff-presence`;
}

export type PresenceScope = "reception" | "meal" | "access";

/**
 * Co panel odpytuje: link obsługi (token) albo panel organizatora (wydarzenie, a dla posiłku
 * i wejścia także jego id — uprawnienia sprawdza trasa tak samo jak akcje organizatora).
 */
export type PresenceRequest =
  | { scope: PresenceScope; token: string }
  | { scope: "reception"; eventId: string }
  | { scope: "meal"; eventId: string; mealId: string }
  | { scope: "access"; eventId: string; levelId: string };

/** Odpowiedź trasy przy kodzie 200: pary [id uczestnika, godzina ISO] albo wyłączony link. */
export type PresenceResponse =
  | { ok: true; present: Array<[string, string]> }
  | { ok: false; error: "link_inactive" };

const MAX_FIELD = 200;

function field(value: unknown): string | null {
  return typeof value === "string" && value.length > 0 && value.length <= MAX_FIELD ? value : null;
}

/** Treść żądania → PresenceRequest albo null (niepoprawne: zły zakres, brak pól, token i id naraz). */
export function parsePresenceRequest(body: unknown): PresenceRequest | null {
  if (!body || typeof body !== "object" || Array.isArray(body)) return null;
  const b = body as Record<string, unknown>;
  const scope = b.scope;
  if (scope !== "reception" && scope !== "meal" && scope !== "access") return null;
  if (b.token !== undefined) {
    const token = field(b.token);
    if (!token || b.eventId !== undefined || b.mealId !== undefined || b.levelId !== undefined) return null;
    return { scope, token };
  }
  const eventId = field(b.eventId);
  if (!eventId) return null;
  if (scope === "reception") {
    return b.mealId === undefined && b.levelId === undefined ? { scope, eventId } : null;
  }
  if (scope === "meal") {
    const mealId = field(b.mealId);
    return mealId && b.levelId === undefined ? { scope, eventId, mealId } : null;
  }
  const levelId = field(b.levelId);
  return levelId && b.mealId === undefined ? { scope, eventId, levelId } : null;
}

function isPresenceList(value: unknown): value is Array<[string, string]> {
  return (
    Array.isArray(value) &&
    value.every((p) => Array.isArray(p) && p.length === 2 && typeof p[0] === "string" && typeof p[1] === "string")
  );
}

/**
 * Pobranie stanu obecności (panel kliencki). null = odpowiedź do pominięcia (brak dostępu, chwilowy
 * błąd, nieoczekiwany kształt) — panel spróbuje przy następnym cyklu. Brak sieci i przerwanie
 * (`signal`) rzucają jak fetch.
 */
export async function fetchPresence(
  request: PresenceRequest,
  signal?: AbortSignal,
  url: string = STAFF_PRESENCE_URL,
): Promise<PresenceResponse | null> {
  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(request),
    cache: "no-store",
    signal,
  });
  if (res.status !== 200) return null;
  const data: unknown = await res.json();
  if (!data || typeof data !== "object") return null;
  const d = data as Record<string, unknown>;
  if (d.ok === true && isPresenceList(d.present)) return { ok: true, present: d.present };
  if (d.ok === false && d.error === "link_inactive") return { ok: false, error: "link_inactive" };
  return null;
}
