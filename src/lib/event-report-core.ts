// Raport po wydarzeniu — czysta logika (bez I/O): zliczenia z surowych wierszy.
// Pobieranie danych: src/lib/event-report.ts.

export type AttendeeRow = {
  id: string;
  status: string;
  checked_in_at: string | null;
  points?: number | null;
  first_name: string | null;
  last_name: string | null;
  company: string | null;
};

export type Attendance = {
  /** Zatwierdzeni (mają dostęp i kod QR). */
  registered: number;
  pending: number;
  /** Odrzuceni przez organizatora. */
  rejected: number;
  /** Sami odwołali rezerwację; brak = baza bez tej informacji (wtedy liczą się jako odrzuceni). */
  cancelled?: number;
  checkedIn: number;
  /** Obecni / zatwierdzeni (0–100) albo null, gdy nikt nie jest zatwierdzony. */
  rate: number | null;
};

export function summarizeAttendance(rows: AttendeeRow[]): Attendance {
  let registered = 0;
  let pending = 0;
  let rejected = 0;
  let checkedIn = 0;
  for (const r of rows) {
    if (r.status === "approved") {
      registered += 1;
      if (r.checked_in_at) checkedIn += 1;
    } else if (r.status === "pending") pending += 1;
    else if (r.status === "rejected") rejected += 1;
  }
  return {
    registered,
    pending,
    rejected,
    checkedIn,
    rate: registered > 0 ? Math.round((checkedIn / registered) * 100) : null,
  };
}

export type SessionRow = { id: string; title: string; starts_at: string | null; room: string | null };
export type SessionStat = {
  id: string;
  title: string;
  room: string | null;
  ratings: number;
  /** Średnia ocen (1 miejsce po przecinku) albo null bez ocen. */
  average: number | null;
  questions: number;
  polls: number;
};

export function sessionStats(
  sessions: SessionRow[],
  feedback: { session_id: string; rating: number | null }[],
  questions: { session_id: string }[],
  polls: { session_id: string }[],
): SessionStat[] {
  const byId = new Map<string, { sum: number; n: number; q: number; p: number }>();
  const get = (id: string) => {
    let s = byId.get(id);
    if (!s) byId.set(id, (s = { sum: 0, n: 0, q: 0, p: 0 }));
    return s;
  };
  for (const f of feedback) {
    if (typeof f.rating === "number") {
      const s = get(f.session_id);
      s.sum += f.rating;
      s.n += 1;
    }
  }
  for (const q of questions) get(q.session_id).q += 1;
  for (const p of polls) get(p.session_id).p += 1;
  return sessions.map((session) => {
    const s = byId.get(session.id) ?? { sum: 0, n: 0, q: 0, p: 0 };
    return {
      id: session.id,
      title: session.title,
      room: session.room,
      ratings: s.n,
      average: s.n > 0 ? Math.round((s.sum / s.n) * 10) / 10 : null,
      questions: s.q,
      polls: s.p,
    };
  });
}

/** Najlepiej ocenione sesje: najwyższa średnia, przy remisie więcej ocen. */
export function topRatedSessions(stats: SessionStat[], limit = 5): SessionStat[] {
  return stats
    .filter((s) => s.average != null)
    .sort((a, b) => (b.average ?? 0) - (a.average ?? 0) || b.ratings - a.ratings)
    .slice(0, limit);
}

export type Networking = {
  /** Nawiązane kontakty (zaakceptowane prośby). */
  contacts: number;
  /** Uczestnicy z co najmniej jednym kontaktem. */
  people: number;
  /** Prośby bez odpowiedzi. */
  pending: number;
};

export function networkingStats(
  rows: { status: string; requester_id: string; recipient_id: string }[],
): Networking {
  const people = new Set<string>();
  let contacts = 0;
  let pending = 0;
  for (const r of rows) {
    if (r.status === "accepted") {
      contacts += 1;
      people.add(r.requester_id);
      people.add(r.recipient_id);
    } else if (r.status === "pending") pending += 1;
  }
  return { contacts, people: people.size, pending };
}

export type PartnerStat = { id: string; name: string; leads: number; visits: number };

/** Kontakty partnerów: aktywne zgody uczestników (bez wycofanych) i wizyty na stoisku. */
export function partnerStats(
  partners: { id: string; name: string }[],
  consents: { partner_id: string; withdrawn_at: string | null }[],
  visits: { partner_id: string }[],
): PartnerStat[] {
  const leads = new Map<string, number>();
  const seen = new Map<string, number>();
  for (const c of consents) if (!c.withdrawn_at) leads.set(c.partner_id, (leads.get(c.partner_id) ?? 0) + 1);
  for (const v of visits) seen.set(v.partner_id, (seen.get(v.partner_id) ?? 0) + 1);
  return partners
    .map((p) => ({ id: p.id, name: p.name, leads: leads.get(p.id) ?? 0, visits: seen.get(p.id) ?? 0 }))
    .sort((a, b) => b.leads - a.leads || b.visits - a.visits || a.name.localeCompare(b.name, "pl"));
}

/** Liczba wierszy na klucz (np. wydane posiłki na posiłek). */
export function countBy<T>(rows: T[], key: (row: T) => string | null | undefined): Map<string, number> {
  const out = new Map<string, number>();
  for (const r of rows) {
    const k = key(r);
    if (k) out.set(k, (out.get(k) ?? 0) + 1);
  }
  return out;
}

/** Ranking punktów (zatwierdzeni z punktami > 0). */
export function topByPoints(rows: AttendeeRow[], limit = 5): { name: string; company: string | null; points: number }[] {
  return rows
    .filter((r) => r.status === "approved" && (r.points ?? 0) > 0)
    .sort((a, b) => (b.points ?? 0) - (a.points ?? 0))
    .slice(0, limit)
    .map((r) => ({
      name: [r.first_name, r.last_name].filter(Boolean).join(" ") || "Uczestnik",
      company: r.company,
      points: r.points ?? 0,
    }));
}

/** Czy wydarzenie się zakończyło (godzina końca minęła albo status „zakończone”). */
export function isEventOver(event: { ends_at: string | null; status: string }, now: Date = new Date()): boolean {
  if (event.status === "completed" || event.status === "archived") return true;
  return event.ends_at ? new Date(event.ends_at).getTime() < now.getTime() : false;
}
