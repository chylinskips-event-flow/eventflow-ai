// Lokalna lista panelu recepcji (bez zależności serwerowych — używane w komponencie klienckim).
// Akcje skanu i meldowania nie odświeżają strony, więc panel sam nanosi ich wynik na wiersze,
// a co kilkanaście sekund scala stan obecności z innych stanowisk.

import type { CheckInResult, ReceptionAttendee } from "@/lib/reception";

/** Ile pasujących wierszy panel renderuje naraz (i o ile dokłada „Pokaż kolejne”). */
export const RECEPTION_ROWS_STEP = 100;

/**
 * Godzina do naniesienia z wyniku meldowania albo null (nic nie zmieniamy). Nowe wejście bez godziny
 * z serwera dostaje `now`; „już zameldowany” — tylko godzinę pierwszego wejścia z serwera (bez niej
 * nie zgadujemy: bieżąca godzina przesunęłaby prawdziwe wejście).
 */
export function checkInTimestamp(result: CheckInResult, now: string): string | null {
  if (!result.ok || !result.attendeeId) return null;
  if (result.checkedInAt) return result.checkedInAt;
  return result.alreadyCheckedIn ? null : now;
}

/**
 * Wynik meldowania (przycisk lub skan) naniesiony na listę (godzina jak w checkInTimestamp).
 * Osoba spoza listy (np. dopisana po załadowaniu strony) trafia na koniec z całym imieniem
 * i nazwiskiem w first_name.
 */
export function applyCheckInResult(
  rows: ReceptionAttendee[],
  result: CheckInResult,
  now: string,
): ReceptionAttendee[] {
  const at = checkInTimestamp(result, now);
  if (at === null || !result.ok || !result.attendeeId) return rows;
  const id = result.attendeeId;
  if (!rows.some((r) => r.id === id)) {
    return [...rows, { id, first_name: result.name, last_name: null, company: null, checked_in_at: at }];
  }
  return rows.map((r) => (r.id === id && r.checked_in_at !== at ? { ...r, checked_in_at: at } : r));
}

/** Komunikat, gdy osoby z listy nie ma już wśród zatwierdzonych (usunięta, odrzucona, anulowana). */
export const STALE_ROW_MESSAGE = "Tej osoby nie ma już na liście zatwierdzonych — lista została zaktualizowana.";
/** Komunikat, gdy osobie z listy wejścia odebrano uprawnienie. */
export const NO_ACCESS_ROW_MESSAGE = "Ta osoba nie ma już uprawnienia do tego wejścia.";

/**
 * Meldowanie z listy odrzucone, bo wiersz jest nieaktualny (strona nie odświeża listy po akcjach):
 * komunikat do pokazania obsłudze albo null, gdy wynik nie oznacza nieaktualnego wiersza.
 */
export function staleRowMessage(result: CheckInResult): string | null {
  if (result.ok) return null;
  if (result.error === "not_found" || result.error === "not_approved") return STALE_ROW_MESSAGE;
  if (result.error === "no_access") return NO_ACCESS_ROW_MESSAGE;
  return null;
}

/** Usunięcie nieaktualnego wiersza z lokalnej listy (bez zmian, gdy go nie ma). */
export function removeRow<T extends { id: string }>(rows: T[], id: string): T[] {
  return rows.some((r) => r.id === id) ? rows.filter((r) => r.id !== id) : rows;
}

/** Cofnięte wejście: wiersz wraca do „jeszcze nie”. */
export function applyUndo(rows: ReceptionAttendee[], attendeeId: string): ReceptionAttendee[] {
  return rows.map((r) => (r.id === attendeeId && r.checked_in_at !== null ? { ...r, checked_in_at: null } : r));
}

/**
 * Scalenie stanu obecności z serwera: wiersz z mapy → godzina z mapy, pozostałe → nieobecni.
 * Wiersze zmienione lokalnie po starcie zapytania (`lastLocalEdit` ≥ `startedAt`) zostają bez
 * zmian — odpowiedź mogła powstać przed tym zapisem. Niezmienione wiersze zachowują tożsamość.
 */
export function mergePresence(
  rows: ReceptionAttendee[],
  present: Array<[string, string]>,
  lastLocalEdit: ReadonlyMap<string, number>,
  startedAt: number,
): ReceptionAttendee[] {
  const map = new Map(present);
  let changed = false;
  const next = rows.map((r) => {
    const edited = lastLocalEdit.get(r.id);
    if (edited !== undefined && edited >= startedAt) return r;
    const at = map.get(r.id) ?? null;
    if (at === r.checked_in_at) return r;
    changed = true;
    return { ...r, checked_in_at: at };
  });
  return changed ? next : rows;
}
