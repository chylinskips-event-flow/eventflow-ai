import { createAdminClient } from "@/lib/supabase/admin";
import { getEventOrderStats, getTicketTypes } from "@/lib/tickets";
import { getEventAccessLevels } from "@/lib/access-levels";
import { hasNoShowColumns, type NoShowEventFields } from "@/lib/no-show-core";
import { throwIfDbError } from "@/lib/db-errors";
import { selectAllById } from "@/lib/paginate";
import {
  networkingStats,
  partnerStats,
  sessionStats,
  topByPoints,
  topRatedSessions,
  type Attendance,
  type AttendeeRow,
  type Networking,
  type PartnerStat,
  type SessionRow,
  type SessionStat,
} from "@/lib/event-report-core";

// Raport po wydarzeniu dla organizatora. Wywołujący sprawdza własność wydarzenia (getOwnEvent);
// tu odczyt przez service_role, zawsze z filtrem event_id.
//
// PostgREST ucina KAŻDY select do 1000 wierszy (także .range(0, 4999)), więc raport nie czyta „wszystkiego
// naraz”: liczności to zapytania count (head), a tam, gdzie potrzebne są wiersze (oceny, wizyty, kontakty),
// pobieramy komplet stronami po id (keyset), tylko z potrzebnymi kolumnami. Błąd bazy → TransientDbError
// (raport z niepełnych danych byłby gorszy niż „spróbuj ponownie”).

export type EventReport = {
  attendance: Attendance;
  tickets: {
    types: { name: string; sold: number; capacity: number | null; price: number }[];
    paidOrders: number;
    /** Grosze. */
    revenue: number;
  };
  sessions: {
    total: number;
    stats: SessionStat[];
    top: SessionStat[];
    ratings: number;
    questions: number;
    polls: number;
  };
  networking: Networking;
  partners: PartnerStat[];
  meals: { name: string; redeemed: number }[];
  access: { name: string; granted: number; checkedIn: number }[];
  gamification: { enabled: boolean; completions: number; top: ReturnType<typeof topByPoints> };
  photos: number;
};

type Db = ReturnType<typeof createAdminClient>;

/** Kolejność jak w agendzie: od najwcześniejszej, bez godziny na końcu, remis po id. */
function bySchedule(a: SessionRow, b: SessionRow): number {
  if (a.starts_at !== b.starts_at) {
    if (a.starts_at == null) return 1;
    if (b.starts_at == null) return -1;
    return a.starts_at < b.starts_at ? -1 : 1;
  }
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

/** Liczba wierszy (count exact, head) — bez pobierania wierszy, więc bez limitu 1000. */
async function headCount(what: string, query: PromiseLike<{ count: number | null; error: unknown }>): Promise<number> {
  const { count, error } = await query;
  throwIfDbError(what, error as { code?: string | null } | null);
  return count ?? 0;
}

/** Frekwencja z liczników po statusie (zamiast liczenia z wycinka 1000 uczestników). */
async function attendanceCounts(db: Db, eventId: string, withCancelled: boolean): Promise<Attendance> {
  const base = () => db.from("attendees").select("id", { count: "exact", head: true }).eq("event_id", eventId);
  const [registered, pending, inactive, checkedIn, cancelled] = await Promise.all([
    headCount("report attendees approved", base().eq("status", "approved")),
    headCount("report attendees pending", base().eq("status", "pending")),
    headCount("report attendees rejected", base().eq("status", "rejected")),
    headCount("report attendees checked in", base().eq("status", "approved").not("checked_in_at", "is", null)),
    withCancelled
      ? headCount("report attendees cancelled", base().eq("status", "rejected").not("cancelled_at", "is", null))
      : undefined,
  ]);
  return {
    registered,
    pending,
    rejected: inactive - (cancelled ?? 0),
    ...(cancelled !== undefined ? { cancelled } : {}),
    checkedIn,
    rate: registered > 0 ? Math.round((checkedIn / registered) * 100) : null,
  };
}

/** Ranking punktów liczony w bazie (ORDER BY points DESC LIMIT) — nie z przypadkowych 1000 uczestników. */
async function topAttendeesByPoints(db: Db, eventId: string, limit = 5): Promise<AttendeeRow[]> {
  const { data, error } = await db
    .from("attendees")
    .select("id, status, checked_in_at, points, first_name, last_name, company")
    .eq("event_id", eventId)
    .eq("status", "approved")
    .gt("points", 0)
    .order("points", { ascending: false })
    .order("id", { ascending: true })
    .limit(limit);
  throwIfDbError("report top points", error);
  return (data ?? []) as AttendeeRow[];
}

/** Komplet wierszy z filtrem `in(column, ids)` (keyset po id); pusta lista id → bez zapytania. */
async function allByIds<T extends { id: string }>(
  db: Db,
  what: string,
  table: string,
  columns: string,
  column: string,
  ids: string[],
): Promise<T[]> {
  if (ids.length === 0) return [];
  return selectAllById<T>(what, (after, size) => {
    let q = db.from(table).select(columns).in(column, ids);
    if (after != null) q = q.gt("id", after);
    return q.order("id", { ascending: true }).limit(size) as unknown as PromiseLike<{
      data: T[] | null;
      error: { code?: string | null } | null;
    }>;
  });
}

/** Komplet wierszy wydarzenia (`event_id`), keyset po id; opcjonalnie `status IN (…)` i `kolumna IS NULL`. */
async function allForEvent<T extends { id: string }>(
  db: Db,
  what: string,
  table: string,
  columns: string,
  eventId: string,
  filter: { statusIn?: string[]; isNull?: string } = {},
): Promise<T[]> {
  return selectAllById<T>(what, (after, size) => {
    let q = db.from(table).select(columns).eq("event_id", eventId);
    if (filter.statusIn) q = q.in("status", filter.statusIn);
    if (filter.isNull) q = q.is(filter.isNull, null);
    if (after != null) q = q.gt("id", after);
    return q.order("id", { ascending: true }).limit(size) as unknown as PromiseLike<{
      data: T[] | null;
      error: { code?: string | null } | null;
    }>;
  });
}

export async function getEventReport(
  event: { id: string; gamification_enabled: boolean } & NoShowEventFields,
): Promise<EventReport> {
  const db = createAdminClient();
  const eventId = event.id;

  const [
    attendance,
    topAttendees,
    ticketTypes,
    orderStats,
    sessionRowsRaw,
    contacts,
    partnersRaw,
    consents,
    mealsRaw,
    accessLevels,
    photos,
  ] = await Promise.all([
    attendanceCounts(db, eventId, hasNoShowColumns(event)),
    topAttendeesByPoints(db, eventId),
    getTicketTypes(eventId),
    getEventOrderStats(eventId),
    allForEvent<SessionRow>(db, "report sessions", "sessions", "id, title, starts_at, room", eventId),
    // Do „osób z kontaktami” potrzebne są pary zaakceptowane; oczekujące tylko do licznika.
    allForEvent<{ id: string; status: string; requester_id: string; recipient_id: string }>(
      db,
      "report contacts",
      "contact_requests",
      "id, status, requester_id, recipient_id",
      eventId,
      { statusIn: ["accepted", "pending"] },
    ),
    allForEvent<{ id: string; name: string }>(db, "report partners", "partners", "id, name", eventId),
    allForEvent<{ id: string; partner_id: string; withdrawn_at: string | null }>(
      db,
      "report lead consents",
      "partner_lead_consents",
      "id, partner_id, withdrawn_at",
      eventId,
      { isNull: "withdrawn_at" },
    ),
    allForEvent<{ id: string; name: string; created_at: string }>(db, "report meals", "event_meals", "id, name, created_at", eventId),
    getEventAccessLevels(eventId),
    headCount(
      "report photos",
      db.from("event_photos").select("id", { count: "exact", head: true }).eq("event_id", eventId).eq("status", "ready"),
    ),
  ]);

  const sessionRows = [...sessionRowsRaw].sort(bySchedule);
  const sessionIds = sessionRows.map((s) => s.id);
  const partnerRows = partnersRaw;
  const mealRows = [...mealsRaw].sort(
    (a, b) => (a.created_at < b.created_at ? -1 : a.created_at > b.created_at ? 1 : a.id < b.id ? -1 : 1),
  );

  // Zależne od list sesji, partnerów i posiłków — drugi rzut zapytań.
  const [feedback, questions, polls, visits, redeemed, completions] = await Promise.all([
    allByIds<{ id: string; session_id: string; rating: number | null }>(
      db,
      "report feedback",
      "feedback",
      "id, session_id, rating",
      "session_id",
      sessionIds,
    ),
    allByIds<{ id: string; session_id: string }>(db, "report questions", "questions", "id, session_id", "session_id", sessionIds),
    allByIds<{ id: string; session_id: string }>(db, "report polls", "polls", "id, session_id", "session_id", sessionIds),
    allByIds<{ id: string; partner_id: string }>(
      db,
      "report booth visits",
      "checkins",
      "id, partner_id",
      "partner_id",
      partnerRows.map((p) => p.id),
    ),
    // Wydane posiłki: licznik per posiłek (posiłków jest kilka, wydań — tysiące).
    Promise.all(
      mealRows.map((m) =>
        headCount(
          "report meal redemptions",
          db.from("meal_redemptions").select("id", { count: "exact", head: true }).eq("meal_id", m.id),
        ),
      ),
    ),
    event.gamification_enabled
      ? headCount(
          "report quest completions",
          db
            .from("quest_completions")
            .select("id, quests!inner(event_id)", { count: "exact", head: true })
            .eq("quests.event_id" as never, eventId),
        )
      : Promise.resolve(0),
  ]);

  const stats = sessionStats(sessionRows, feedback, questions, polls);

  return {
    attendance,
    tickets: {
      types: ticketTypes.map((t) => ({
        name: t.name,
        sold: t.paid_quantity ?? t.quantity_sold,
        capacity: t.quantity_total,
        price: t.price,
      })),
      paidOrders: orderStats.paidOrders,
      revenue: orderStats.revenue,
    },
    sessions: {
      total: sessionRows.length,
      stats,
      top: topRatedSessions(stats),
      ratings: stats.reduce((n, s) => n + s.ratings, 0),
      questions: stats.reduce((n, s) => n + s.questions, 0),
      polls: stats.reduce((n, s) => n + s.polls, 0),
    },
    networking: networkingStats(contacts),
    partners: partnerStats(partnerRows, consents, visits),
    meals: mealRows.map((m, i) => ({ name: m.name, redeemed: redeemed[i] ?? 0 })),
    access: accessLevels.map((l) => ({ name: l.name, granted: l.granted, checkedIn: l.checkedIn })),
    gamification: { enabled: event.gamification_enabled, completions, top: topByPoints(topAttendees) },
    photos,
  };
}

/** Raport jako CSV: sekcja; wskaźnik; wartość (dla polskiego Excela). */
export function reportCsvRows(report: EventReport, formatMoney: (grosze: number) => string): (string | number)[][] {
  const a = report.attendance;
  const rows: (string | number)[][] = [
    ["Frekwencja", "Zarejestrowani (zatwierdzeni)", a.registered],
    ["Frekwencja", "Obecni na miejscu", a.checkedIn],
    ["Frekwencja", "Frekwencja %", a.rate ?? ""],
    ["Frekwencja", "Oczekujący na zatwierdzenie", a.pending],
    ["Frekwencja", "Odrzuceni", a.rejected],
    ...(a.cancelled ? [["Frekwencja", "Odwołani przez uczestników", a.cancelled]] : []),
    ["Bilety", "Opłacone zamówienia", report.tickets.paidOrders],
    ["Bilety", "Przychód", formatMoney(report.tickets.revenue)],
    ...report.tickets.types.map((t) => ["Bilety", `Sprzedane: ${t.name}`, t.sold] as (string | number)[]),
    ["Sesje", "Liczba sesji", report.sessions.total],
    ["Sesje", "Oceny sesji", report.sessions.ratings],
    ["Sesje", "Pytania z sali", report.sessions.questions],
    ["Sesje", "Ankiety", report.sessions.polls],
    ...report.sessions.stats.map(
      (s) =>
        [
          "Sesja",
          s.title,
          `średnia ${s.average ?? "—"} (${s.ratings} ocen), pytań: ${s.questions}, ankiet: ${s.polls}`,
        ] as (string | number)[],
    ),
    ["Networking", "Nawiązane kontakty", report.networking.contacts],
    ["Networking", "Uczestnicy z kontaktami", report.networking.people],
    ["Networking", "Prośby bez odpowiedzi", report.networking.pending],
    ...report.partners.map(
      (p) => ["Partner", p.name, `kontakty za zgodą: ${p.leads}, wizyty na stoisku: ${p.visits}`] as (string | number)[],
    ),
    ...report.meals.map((m) => ["Posiłek", m.name, m.redeemed] as (string | number)[]),
    ...report.access.map((l) => ["Strefa", l.name, `wejść: ${l.checkedIn} z ${l.granted} uprawnionych`] as (string | number)[]),
    ["Zdjęcia", "Zdjęcia w galerii", report.photos],
  ];
  if (report.gamification.enabled) rows.push(["Grywalizacja", "Ukończone zadania", report.gamification.completions]);
  return rows;
}
