import { createAdminClient } from "@/lib/supabase/admin";
import { getTicketTypes } from "@/lib/tickets";
import { getEventAccessLevels } from "@/lib/access-levels";
import {
  countBy,
  networkingStats,
  partnerStats,
  sessionStats,
  summarizeAttendance,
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

export async function getEventReport(event: { id: string; gamification_enabled: boolean }): Promise<EventReport> {
  const db = createAdminClient();
  const eventId = event.id;

  const [
    { data: attendees },
    ticketTypes,
    { data: orders },
    { data: sessions },
    { data: contacts },
    { data: partners },
    { data: consents },
    { data: meals },
    accessLevels,
    { count: photos },
  ] = await Promise.all([
    db
      .from("attendees")
      .select("id, status, checked_in_at, points, first_name, last_name, company")
      .eq("event_id", eventId),
    getTicketTypes(eventId),
    db.from("orders").select("status, total_amount").eq("event_id", eventId),
    db.from("sessions").select("id, title, starts_at, room").eq("event_id", eventId).order("starts_at", { ascending: true }),
    db.from("contact_requests").select("status, requester_id, recipient_id").eq("event_id", eventId),
    db.from("partners").select("id, name").eq("event_id", eventId),
    db.from("partner_lead_consents").select("partner_id, withdrawn_at").eq("event_id", eventId),
    db.from("event_meals").select("id, name").eq("event_id", eventId).order("created_at", { ascending: true }),
    getEventAccessLevels(eventId),
    db.from("event_photos").select("id", { count: "exact", head: true }).eq("event_id", eventId).eq("status", "ready"),
  ]);

  const sessionRows = (sessions ?? []) as SessionRow[];
  const sessionIds = sessionRows.map((s) => s.id);
  const partnerRows = (partners ?? []) as { id: string; name: string }[];
  const mealRows = (meals ?? []) as { id: string; name: string }[];

  // Zależne od list sesji, partnerów i posiłków — drugi rzut zapytań.
  const [{ data: feedback }, { data: questions }, { data: polls }, { data: visits }, { data: redemptions }, completions] =
    await Promise.all([
      sessionIds.length
        ? db.from("feedback").select("session_id, rating").in("session_id", sessionIds)
        : Promise.resolve({ data: [] }),
      sessionIds.length
        ? db.from("questions").select("session_id").in("session_id", sessionIds)
        : Promise.resolve({ data: [] }),
      sessionIds.length
        ? db.from("polls").select("session_id").in("session_id", sessionIds)
        : Promise.resolve({ data: [] }),
      partnerRows.length
        ? db.from("checkins").select("partner_id").in("partner_id", partnerRows.map((p) => p.id))
        : Promise.resolve({ data: [] }),
      mealRows.length
        ? db.from("meal_redemptions").select("meal_id").in("meal_id", mealRows.map((m) => m.id))
        : Promise.resolve({ data: [] }),
      event.gamification_enabled
        ? db
            .from("quest_completions")
            .select("id, quests!inner(event_id)", { count: "exact", head: true })
            .eq("quests.event_id" as never, eventId)
            .then(({ count }) => count ?? 0)
        : Promise.resolve(0),
    ]);

  const attendeeRows = (attendees ?? []) as AttendeeRow[];
  const paid = (orders ?? []).filter((o) => o.status === "paid" || o.status === "paid_overbooked");
  const stats = sessionStats(
    sessionRows,
    (feedback ?? []) as { session_id: string; rating: number | null }[],
    (questions ?? []) as { session_id: string }[],
    (polls ?? []) as { session_id: string }[],
  );
  const redeemed = countBy((redemptions ?? []) as { meal_id: string }[], (r) => r.meal_id);

  return {
    attendance: summarizeAttendance(attendeeRows),
    tickets: {
      types: ticketTypes.map((t) => ({
        name: t.name,
        sold: t.paid_quantity ?? t.quantity_sold,
        capacity: t.quantity_total,
        price: t.price,
      })),
      paidOrders: paid.length,
      revenue: paid.reduce((sum, o) => sum + ((o.total_amount as number | null) ?? 0), 0),
    },
    sessions: {
      total: sessionRows.length,
      stats,
      top: topRatedSessions(stats),
      ratings: stats.reduce((n, s) => n + s.ratings, 0),
      questions: stats.reduce((n, s) => n + s.questions, 0),
      polls: stats.reduce((n, s) => n + s.polls, 0),
    },
    networking: networkingStats((contacts ?? []) as { status: string; requester_id: string; recipient_id: string }[]),
    partners: partnerStats(
      partnerRows,
      (consents ?? []) as { partner_id: string; withdrawn_at: string | null }[],
      (visits ?? []) as { partner_id: string }[],
    ),
    meals: mealRows.map((m) => ({ name: m.name, redeemed: redeemed.get(m.id) ?? 0 })),
    access: accessLevels.map((l) => ({ name: l.name, granted: l.granted, checkedIn: l.checkedIn })),
    gamification: { enabled: event.gamification_enabled, completions, top: topByPoints(attendeeRows) },
    photos: photos ?? 0,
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
