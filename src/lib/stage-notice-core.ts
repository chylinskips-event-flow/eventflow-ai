// Mail do uczestników przy premierze etapu — czysta logika (client-safe, testowalna).

/** Podsumowanie dla panelu. */
export type StageNoticeSummary = {
  /** Ostatni start wysyłki (granica kolejki „Doślij”); null — mail jeszcze nie wychodził. */
  startedAt: string | null;
  /** Ilu dostało mail o tym etapie. */
  sent: number;
  /** Kolejka „Doślij”: zapisani do ostatniego startu, bez maila. */
  remaining: number;
  /** Kto dostałby mail przy starcie teraz (np. przy ponownej premierze): wszyscy bez maila. */
  pendingNow: number;
};

type Candidate = { id: string; email: string | null; created_at: string };

/**
 * Kolejka wysyłki: zatwierdzeni uczestnicy z adresem, bez maila o tym etapie, zapisani najpóźniej
 * w chwili startu (zapisani później widzą już treść, więc nie potrzebują powiadomienia).
 * `startedAt` null = start teraz (bez granicy).
 */
export function noticeQueue<T extends Candidate>(attendees: T[], notified: ReadonlySet<string>, startedAt: string | null): T[] {
  const cutoff = startedAt ? Date.parse(startedAt) : Number.POSITIVE_INFINITY;
  return attendees.filter((a) => a.email?.trim() && !notified.has(a.id) && Date.parse(a.created_at) <= cutoff);
}

export function summarizeNotices<T extends Candidate>(
  attendees: T[],
  notified: ReadonlySet<string>,
  startedAt: string | null,
): StageNoticeSummary {
  const ids = new Set(attendees.map((a) => a.id));
  return {
    startedAt,
    sent: [...notified].filter((id) => ids.has(id)).length,
    remaining: startedAt ? noticeQueue(attendees, notified, startedAt).length : 0,
    pendingNow: noticeQueue(attendees, notified, null).length,
  };
}

/**
 * Czy klient ma wołać kolejną partię. Partia, w której nic nie wyszło i nikogo nie zajęła inna
 * karta, oznacza awarię dostawcy — przerywamy zamiast męczyć resztę listy.
 */
export function shouldContinue(batch: { sent: number; skipped: number; remaining: number }): boolean {
  return batch.remaining > 0 && (batch.sent > 0 || batch.skipped > 0);
}
