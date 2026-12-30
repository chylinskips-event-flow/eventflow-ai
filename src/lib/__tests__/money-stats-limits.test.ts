import { beforeEach, describe, expect, it, vi } from "vitest";

// Luka 13 (pieniądze, statystyki, raporty): PostgREST zwraca najwyżej 1000 wierszy na zapytanie (max_rows),
// także przy .range(0, 4999). Atrapa klienta poniżej ucina każdą odpowiedź do 1000 wierszy jak PostgREST
// i obsługuje filtry, ORDER, LIMIT oraz count/head — testy sprawdzają, że przy >1000 wierszach liczby
// i listy są kompletne.

type Row = Record<string, unknown>;
const MAX_ROWS = 1000;

const db = {
  tables: {} as Record<string, Row[]>,
  queries: [] as string[],
  failTable: null as string | null,
};

function get(row: Row, path: string): unknown {
  return path.split(".").reduce<unknown>((v, k) => (v as Row | null | undefined)?.[k], row);
}

function builder(table: string) {
  const preds: ((r: Row) => boolean)[] = [];
  const orders: { col: string; asc: boolean }[] = [];
  let limit: number | null = null;
  let range: [number, number] | null = null;
  let head = false;
  let counted = false;

  const run = () => {
    db.queries.push(table);
    if (db.failTable === table) return { data: null, count: null, error: { code: "57014", message: "timeout" } };
    let rows = (db.tables[table] ?? []).filter((r) => preds.every((p) => p(r)));
    const count = rows.length;
    if (head) return { data: null, count, error: null };
    rows = [...rows].sort((a, b) => {
      for (const o of orders) {
        const x = get(a, o.col) as string | number;
        const y = get(b, o.col) as string | number;
        if (x === y) continue;
        return (x < y ? -1 : 1) * (o.asc ? 1 : -1);
      }
      return 0;
    });
    if (range) rows = rows.slice(range[0], range[1] + 1);
    if (limit != null) rows = rows.slice(0, limit);
    rows = rows.slice(0, MAX_ROWS); // max_rows PostgREST
    return { data: rows, count: counted ? count : null, error: null };
  };

  const b = {
    select: (_cols?: string, opts?: { count?: string; head?: boolean }) => {
      head = Boolean(opts?.head);
      counted = Boolean(opts?.count);
      return b;
    },
    eq: (c: string, v: unknown) => (preds.push((r) => get(r, c) === v), b),
    in: (c: string, vs: unknown[]) => (preds.push((r) => vs.includes(get(r, c))), b),
    gt: (c: string, v: string | number) => (preds.push((r) => (get(r, c) as string | number) > v), b),
    is: (c: string, v: null) => (preds.push((r) => (get(r, c) ?? null) === v), b),
    not: (c: string, op: string, v: null) => {
      if (op !== "is") throw new Error("not() tylko z is");
      preds.push((r) => (get(r, c) ?? null) !== v);
      return b;
    },
    order: (col: string, opts?: { ascending?: boolean }) => (orders.push({ col, asc: opts?.ascending ?? true }), b),
    limit: (n: number) => ((limit = n), b),
    range: (from: number, to: number) => ((range = [from, to]), b),
    then: (resolve: (r: ReturnType<typeof run>) => unknown, reject?: (e: unknown) => unknown) =>
      Promise.resolve().then(run).then(resolve, reject),
  };
  return b;
}

const client = {
  from: (table: string) => builder(table),
  rpc: (name: string) => builder(`rpc:${name}`),
  auth: { admin: { listUsers: async () => ({ data: { users: [] }, error: null }) } },
};

vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => client }));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => client }));
vi.mock("@/lib/access-levels", () => ({ getEventAccessLevels: async () => [] }));

const { getEventOrderStats, summarizeOrders } = await import("@/lib/tickets");
const { getEventReport } = await import("@/lib/event-report");
const { getPartnerStats } = await import("@/lib/partners");
const { listOrganizations, listEvents, listExternalSiteEvents } = await import("@/lib/platform-data");

const pad = (n: number) => String(n).padStart(6, "0");
/** Id-ki w losowej kolejności względem dat — keyset po id nie może zależeć od kolejności wstawiania. */
const id = (prefix: string, n: number) => `${prefix}-${pad((n * 7919) % 1_000_003)}`;

const NOW = Date.parse("2026-12-16T12:00:00Z");

beforeEach(() => {
  db.tables = {};
  db.queries = [];
  db.failTable = null;
});

describe("getEventOrderStats — komplet zamówień, nie 1000", () => {
  it("2500 zamówień: przychód, opłacone, bilety, rezerwacje, nadkomplet i zwroty z całości", async () => {
    const orders: Row[] = [];
    for (let i = 0; i < 2500; i++) {
      const status = i < 1800 ? "paid" : i < 1900 ? "paid_overbooked" : i < 2000 ? "refunded" : i < 2100 ? "pending" : "failed";
      orders.push({
        id: id("o", i),
        event_id: "ev1",
        status,
        total_amount: 1000,
        // Połowa oczekujących świeża (rezerwacja trwa), połowa porzucona.
        created_at: status === "pending" && i % 2 === 0 ? "2026-12-16T11:59:00Z" : "2026-12-01T10:00:00Z",
        order_items: [{ quantity: 2 }],
      });
    }
    orders.push({ id: "o-other", event_id: "ev2", status: "paid", total_amount: 99999, created_at: null, order_items: [] });
    db.tables.orders = orders;

    const s = await getEventOrderStats("ev1", { withItems: true, now: NOW });
    expect(s.total).toBe(2500);
    expect(s.paidOrders).toBe(1900);
    expect(s.revenue).toBe(1900 * 1000);
    expect(s.paidTickets).toBe(1900 * 2);
    expect(s.overbooked).toBe(100);
    expect(s.refunded).toBe(100);
    expect(s.held + s.expired).toBe(100);
    expect(s.held).toBe(50);
    expect(db.queries.filter((t) => t === "orders")).toHaveLength(3);
  });

  it("błąd bazy to TransientDbError, nie zera", async () => {
    db.failTable = "orders";
    await expect(getEventOrderStats("ev1")).rejects.toMatchObject({ name: "TransientDbError", code: "57014" });
  });

  it("summarizeOrders: puste zamówienie bez pozycji i bez kwoty", () => {
    expect(summarizeOrders([{ id: "a", status: "paid", total_amount: null, created_at: null }], NOW)).toMatchObject({
      total: 1,
      paidOrders: 1,
      revenue: 0,
      paidTickets: 0,
    });
  });
});

describe("getEventReport — liczby z całego wydarzenia", () => {
  it("osoby, które same odwołały rezerwację, nie są liczone jako odrzucone", async () => {
    const row = (n: number, status: string, cancelled_at: string | null) => ({ id: id("a", n), event_id: "ev1", status, checked_in_at: null, cancelled_at, points: 0 });
    db.tables.attendees = [
      row(1, "rejected", "2026-12-01T10:00:00Z"),
      row(2, "rejected", "2026-12-02T10:00:00Z"),
      row(3, "rejected", null),
      row(4, "approved", null),
    ];
    const event = { id: "ev1", gamification_enabled: false };
    expect((await getEventReport({ ...event, registration_invoice: "off" })).attendance).toMatchObject({ rejected: 1, cancelled: 2 });
    // Baza bez kolumny: jak dotąd.
    expect((await getEventReport(event)).attendance).toMatchObject({ rejected: 3 });
  });

  it("frekwencja, przychód, oceny, wizyty, kontakty, leady i posiłki ponad 1000 wierszy", async () => {
    const attendees: Row[] = [];
    for (let i = 0; i < 3000; i++) {
      attendees.push({
        id: id("a", i),
        event_id: "ev1",
        status: i < 2400 ? "approved" : i < 2700 ? "pending" : "rejected",
        checked_in_at: i < 1500 ? "2026-12-10T08:00:00Z" : null,
        // Liderzy rankingu na samym końcu tabeli (poza pierwszym tysiącem).
        points: i >= 2390 && i < 2400 ? 1000 + i : i % 3,
        first_name: `Imię${i}`,
        last_name: null,
        company: null,
      });
    }
    db.tables.attendees = attendees;
    db.tables.orders = Array.from({ length: 1200 }, (_, i) => ({
      id: id("o", i),
      event_id: "ev1",
      status: "paid",
      total_amount: 500,
      created_at: "2026-12-01T10:00:00Z",
    }));
    db.tables.sessions = [
      { id: "s2", event_id: "ev1", title: "Panel", starts_at: "2026-12-10T12:00:00Z", room: null },
      { id: "s1", event_id: "ev1", title: "Otwarcie", starts_at: "2026-12-10T09:00:00Z", room: "A" },
      { id: "s3", event_id: "ev1", title: "Bez godziny", starts_at: null, room: null },
    ];
    db.tables.feedback = Array.from({ length: 2600 }, (_, i) => ({
      id: id("f", i),
      session_id: i < 2000 ? "s1" : "s2",
      rating: i < 2000 ? 4 : 5,
    }));
    db.tables.questions = Array.from({ length: 1100 }, (_, i) => ({ id: id("q", i), session_id: "s2" }));
    db.tables.polls = [{ id: "p1", session_id: "s3" }];
    db.tables.partners = [
      { id: "pa", event_id: "ev1", name: "Alfa" },
      { id: "pb", event_id: "ev1", name: "Beta" },
    ];
    db.tables.checkins = Array.from({ length: 2500 }, (_, i) => ({ id: id("c", i), partner_id: i < 1700 ? "pa" : "pb" }));
    db.tables.partner_lead_consents = Array.from({ length: 1300 }, (_, i) => ({
      id: id("l", i),
      event_id: "ev1",
      partner_id: "pb",
      withdrawn_at: i < 100 ? "2026-12-11T00:00:00Z" : null,
    }));
    db.tables.contact_requests = Array.from({ length: 1500 }, (_, i) => ({
      id: id("cr", i),
      event_id: "ev1",
      status: i < 1200 ? "accepted" : i < 1400 ? "pending" : "declined",
      requester_id: `r${i}`,
      recipient_id: "hub",
    }));
    db.tables.event_meals = [
      { id: "m2", event_id: "ev1", name: "Kolacja", created_at: "2026-12-10T18:00:00Z" },
      { id: "m1", event_id: "ev1", name: "Obiad", created_at: "2026-12-10T12:00:00Z" },
    ];
    db.tables.meal_redemptions = Array.from({ length: 1800 }, (_, i) => ({ id: id("r", i), meal_id: i < 1500 ? "m1" : "m2" }));
    db.tables.event_photos = Array.from({ length: 1234 }, (_, i) => ({ id: id("ph", i), event_id: "ev1", status: "ready" }));

    const r = await getEventReport({ id: "ev1", gamification_enabled: false });

    expect(r.attendance).toEqual({ registered: 2400, pending: 300, rejected: 300, checkedIn: 1500, rate: 63 });
    expect(r.gamification.top.map((t) => t.points)).toEqual([3399, 3398, 3397, 3396, 3395]);
    expect(r.tickets).toMatchObject({ paidOrders: 1200, revenue: 1200 * 500 });
    expect(r.sessions.stats.map((s) => s.id)).toEqual(["s1", "s2", "s3"]);
    expect(r.sessions.ratings).toBe(2600);
    expect(r.sessions.stats[0]).toMatchObject({ ratings: 2000, average: 4 });
    expect(r.sessions.questions).toBe(1100);
    expect(r.sessions.polls).toBe(1);
    expect(r.partners).toEqual([
      { id: "pb", name: "Beta", leads: 1200, visits: 800 },
      { id: "pa", name: "Alfa", leads: 0, visits: 1700 },
    ]);
    expect(r.networking).toEqual({ contacts: 1200, people: 1201, pending: 200 });
    expect(r.meals).toEqual([
      { name: "Obiad", redeemed: 1500 },
      { name: "Kolacja", redeemed: 300 },
    ]);
    expect(r.photos).toBe(1234);
  });

  it("błąd odczytu przerywa raport (TransientDbError), zamiast zaniżać liczby", async () => {
    db.tables.sessions = [{ id: "s1", event_id: "ev1", title: "A", starts_at: null, room: null }];
    db.failTable = "feedback";
    await expect(getEventReport({ id: "ev1", gamification_enabled: false })).rejects.toMatchObject({
      name: "TransientDbError",
    });
  });
});

describe("getPartnerStats — wszystkie wizyty na stoiskach", () => {
  it("2500 check-inów tego wydarzenia, bez cudzych", async () => {
    db.tables.checkins = [
      ...Array.from({ length: 2500 }, (_, i) => ({
        id: id("c", i),
        partner_id: i % 2 ? "pa" : "pb",
        lead_consent_given: i % 5 === 0,
        partners: { event_id: "ev1" },
      })),
      { id: "c-other", partner_id: "px", lead_consent_given: true, partners: { event_id: "ev2" } },
    ];
    const stats = await getPartnerStats("ev1");
    expect(stats).toEqual({ pa: { checkins: 1250, leads: 250 }, pb: { checkins: 1250, leads: 250 } });
  });

  it("błąd bazy → TransientDbError", async () => {
    db.failTable = "checkins";
    await expect(getPartnerStats("ev1")).rejects.toMatchObject({ name: "TransientDbError" });
  });
});

describe("panel operatora — bez ucinania do 1000 (dawne .range(0, 4999))", () => {
  it("listOrganizations: 1500 organizacji z subskrypcjami, zawieszeniami i liczbą wydarzeń", async () => {
    const orgs = Array.from({ length: 1500 }, (_, i) => ({
      id: id("org", i),
      name: `Org ${i}`,
      slug: `org-${i}`,
      owner_user_id: `u${i}`,
      billing_email: null,
      created_at: new Date(Date.UTC(2026, 0, 1) + i * 60_000).toISOString(),
    }));
    db.tables.organizations = orgs;
    db.tables["rpc:platform_org_event_counts"] = orgs.map((o) => ({ organization_id: o.id, events: 2 }));
    db.tables.subscriptions = orgs.map((o) => ({
      organization_id: o.id,
      plan_key: "pro",
      status: "active",
      current_period_end: null,
      stripe_subscription_id: null,
    }));
    db.tables.entitlement_overrides = [];
    db.tables.organization_suspensions = orgs.slice(1200).map((o) => ({ organization_id: o.id, reason: null, created_at: o.created_at }));
    db.tables.plan_selections = orgs.slice(0, 1100).map((o) => ({
      organization_id: o.id,
      plan_key: "pro",
      selected_by: null,
      created_at: o.created_at,
      updated_at: o.created_at,
    }));
    db.tables.plans = [{ key: "pro", name: "Pro", sort_order: 1, is_active: true, features: {}, limits: {} }];

    const list = await listOrganizations();
    expect(list).toHaveLength(1500);
    // Najnowsze na górze.
    expect(list[0].name).toBe("Org 1499");
    expect(list[1499].name).toBe("Org 0");
    expect(list.every((o) => o.event_count === 2 && o.subscription?.plan_key === "pro")).toBe(true);
    expect(list.filter((o) => o.suspension).length).toBe(300);
    expect(list.filter((o) => o.selection).length).toBe(1100);
  });

  it("listEvents i listExternalSiteEvents: zawieszenia i zaufanie ponad 1000 wierszy", async () => {
    db.tables.events = [
      { id: "e1", name: "E", slug: "e", status: "live", starts_at: null, created_at: "2026-12-01", updated_at: "2026-12-01", organization_id: id("org", 1400), organizations: { name: "O" }, deleted_at: null, external_site_redirect: true, external_site_url: "https://x.test" },
    ];
    db.tables.event_suspensions = [
      ...Array.from({ length: 1200 }, (_, i) => ({ event_id: id("ev", i), reason: null, created_at: "2026-12-01" })),
      { event_id: "e1", reason: "spam", created_at: "2026-12-02" },
    ];
    db.tables.organization_suspensions = Array.from({ length: 1500 }, (_, i) => ({ organization_id: id("org", i) }));
    db.tables.organization_redirect_trust = Array.from({ length: 1500 }, (_, i) => ({ organization_id: id("org", i) }));
    db.tables["rpc:platform_event_counts"] = [{ event_id: "e1", attendees: 5, tickets: 3 }];

    const events = await listEvents();
    expect(events[0]).toMatchObject({ suspension: { reason: "spam" }, organization_suspended: true });
    const ext = await listExternalSiteEvents();
    expect(ext[0].trusted).toBe(true);
  });
});
