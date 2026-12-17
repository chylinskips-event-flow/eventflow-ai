// Typy i stałe dodatkowych wejść bezpieczne dla komponentów klienckich (bez klienta service_role).

export const ACCESS_LEVEL_NAME_MAX = 80;
export const ACCESS_LEVEL_CAPACITY_MAX = 100000;

export type AccessLevel = {
  id: string;
  event_id: string;
  name: string;
  /** null = lista otwarta, bez limitu miejsc */
  capacity: number | null;
  access_token: string | null;
};

export type AccessLevelSummary = AccessLevel & { granted: number; checkedIn: number };

/** Uczestnik na liście dodatkowego wejścia (tylko osoby z uprawnieniem). */
export type AccessAttendee = {
  id: string;
  first_name: string | null;
  last_name: string | null;
  company: string | null;
  /** Pole o tej nazwie, żeby lista działała z panelem wydawania (MealPanel). */
  redeemed_at: string | null;
};

/** Zatwierdzony uczestnik wydarzenia z informacją, czy ma uprawnienie. */
export type GrantCandidate = {
  id: string;
  first_name: string | null;
  last_name: string | null;
  company: string | null;
  email: string | null;
  granted: boolean;
  checked_in_at: string | null;
};

export type AccessActionResult = { ok: true; message?: string } | { ok: false; error: string };

/** Synchronizacja panelu wejścia — ten sam kształt co przy posiłkach (wspólny MealPanel). */
export type { PresenceResult } from "@/lib/meals-shared";

/**
 * Pole „limit miejsc” z formularza: puste = bez limitu.
 * Zwraca liczbę, null (bez limitu) albo komunikat błędu.
 */
export function parseCapacity(raw: string): { ok: true; value: number | null } | { ok: false; error: string } {
  const text = raw.trim();
  if (!text) return { ok: true, value: null };
  if (!/^\d+$/.test(text)) return { ok: false, error: "Limit miejsc musi być liczbą całkowitą." };
  const value = Number(text);
  if (value < 1) return { ok: false, error: "Limit miejsc musi wynosić co najmniej 1. Zostaw puste pole, jeśli bez limitu." };
  if (value > ACCESS_LEVEL_CAPACITY_MAX) {
    return { ok: false, error: `Limit miejsc może wynosić najwyżej ${ACCESS_LEVEL_CAPACITY_MAX}.` };
  }
  return { ok: true, value };
}

/** „12 / 40 miejsc” albo „12 osób (bez limitu)”. */
export function capacityLabel(granted: number, capacity: number | null): string {
  if (capacity === null) return `${granted} ${pluralPeople(granted)} (bez limitu)`;
  return `${granted} / ${capacity} miejsc`;
}

export function pluralPeople(n: number): string {
  if (n === 1) return "osoba";
  const lastTwo = n % 100;
  const last = n % 10;
  if (last >= 2 && last <= 4 && !(lastTwo >= 12 && lastTwo <= 14)) return "osoby";
  return "osób";
}

/** Napisy panelu skanowania dodatkowego wejścia (MealPanel z innymi etykietami). */
export const ACCESS_PANEL_LABELS = {
  counter: "weszło",
  done: "Weszli",
  waiting: "Jeszcze nie",
  action: "Wpuść",
  undo: "Cofnij wejście",
  scanSuccess: "Wejście",
  scanAlready: "Już wszedł",
  scanNotApproved: "Zgłoszenie niezatwierdzone",
  scanNoAccess: "Brak uprawnienia",
  empty: "Brak osób z dostępem",
};
