// Lokalna lista panelu recepcji (bez zależności serwerowych — używane w komponencie klienckim).
// Akcje skanu i meldowania nie odświeżają strony, więc panel sam nanosi ich wynik na wiersze,
// a co kilkanaście sekund scala stan obecności z innych stanowisk.

import type { CheckInResult, ReceptionAttendee } from "@/lib/reception";

/** Ile pasujących wierszy panel renderuje naraz (i o ile dokłada „Pokaż kolejne”). */
export const RECEPTION_ROWS_STEP = 100;

/**
 * Wynik meldowania (przycisk lub skan) naniesiony na listę. Nowe wejście bez godziny z serwera
 * dostaje `now`; „już zameldowany” — godzinę pierwszego wejścia. Osoba spoza listy (np. dopisana
 * po załadowaniu strony) trafia na koniec z całym imieniem i nazwiskiem w first_name.
 */
export function applyCheckInResult(
  rows: ReceptionAttendee[],
  result: CheckInResult,
  now: string,
): ReceptionAttendee[] {
  if (!result.ok || !result.attendeeId) return rows;
  const id = result.attendeeId;
  const at = result.checkedInAt ?? now;
  if (!rows.some((r) => r.id === id)) {
    return [...rows, { id, first_name: result.name, last_name: null, company: null, checked_in_at: at }];
  }
  return rows.map((r) => (r.id === id && r.checked_in_at !== at ? { ...r, checked_in_at: at } : r));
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
