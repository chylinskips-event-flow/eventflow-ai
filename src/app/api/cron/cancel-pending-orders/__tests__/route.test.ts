import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const purge = vi.fn(async () => 3);
vi.mock("@/lib/sales-inquiry-retention", () => ({ purgeClosedInquiries: () => purge() }));
vi.mock("@/lib/usage-limits", () => ({ purgeOldUsageCounters: async () => {} }));
const purgeRateLimit = vi.fn(async () => {});
vi.mock("@/lib/registration-rate-limit", () => ({ purgeOldRateLimitHits: () => purgeRateLimit() }));
const purgeAccessLink = vi.fn(async () => {});
vi.mock("@/lib/access-link", () => ({ purgeOldAccessLinkRequests: () => purgeAccessLink() }));
const purgeVisits = vi.fn(async () => {});
vi.mock("@/lib/page-visits", () => ({ purgeOldPageVisits: () => purgeVisits() }));
const outbox = { fail: false };
const processOutbox = vi.fn(async (_opts: { limit?: number }) => {
  if (outbox.fail) throw new Error("boom");
  return { sent: 2, failed: 0, retried: 1 };
});
const purgeOutbox = vi.fn(async () => {});
vi.mock("@/lib/email/outbox", () => ({
  processOutbox: (opts: { limit?: number }) => processOutbox(opts),
  purgeOldEmailOutbox: () => purgeOutbox(),
}));

// Baza: funkcje RPC puli biletów (wyniki ustawiane per test) i tabele dla pętli sprzed migracji.
type Res = { data: unknown; error: { code?: string } | null };
const MISSING = { code: "PGRST202" };
const db = {
  rpc: {} as Record<string, (args: Record<string, unknown>) => Res>,
  rpcCalls: [] as { fn: string; args: Record<string, unknown> }[],
  tables: {} as Record<string, (op: string, filters: [string, unknown][]) => Res>,
  tableCalls: [] as string[],
};
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    rpc: async (fn: string, args: Record<string, unknown> = {}) => {
      db.rpcCalls.push({ fn, args });
      const handler = db.rpc[fn];
      return handler ? handler(args) : { data: null, error: MISSING };
    },
    from: (table: string) => {
      let op = "select";
      const filters: [string, unknown][] = [];
      const run = async () => {
        db.tableCalls.push(`${table}:${op}:${filters.map(([k, v]) => `${k}=${v}`).join(",")}`);
        return db.tables[table]?.(op, filters) ?? { data: null, error: null };
      };
      const b: Record<string, unknown> = {
        select: () => b,
        update: () => ((op = "update"), b),
        eq: (k: string, v: unknown) => (filters.push([`eq:${k}`, v]), b),
        lt: (k: string, v: unknown) => (filters.push([`lt:${k}`, v]), b),
        like: (k: string, v: unknown) => (filters.push([`like:${k}`, v]), b),
        maybeSingle: run,
        then: (resolve: (r: Res) => unknown) => run().then(resolve),
      };
      return b;
    },
  }),
}));

const { GET } = await import("../route");
const { NextRequest } = await import("next/server");
const { EXPIRE_BATCH } = await import("@/lib/ticket-pool");

const req = (auth?: string) =>
  new NextRequest("https://eventro.pl/api/cron/cancel-pending-orders", auth ? { headers: { authorization: auth } } : {});

const expireRow = (cancelled: number, released: number, ids: string[] = []) => ({
  data: [{ cancelled_orders: cancelled, released_quantity: released, ticket_type_ids: ids }],
  error: null,
});

beforeEach(() => {
  purge.mockClear();
  purgeRateLimit.mockClear();
  purgeAccessLink.mockClear();
  purgeVisits.mockClear();
  processOutbox.mockClear();
  purgeOutbox.mockClear();
  outbox.fail = false;
  db.rpc = {
    expire_pending_orders: () => expireRow(0, 0),
    ticket_pool_events_to_reconcile: () => ({ data: [], error: null }),
    reconcile_ticket_pools: () => ({ data: [], error: null }),
  };
  db.rpcCalls = [];
  db.tables = {};
  db.tableCalls = [];
  vi.stubEnv("CRON_SECRET", "s3cret");
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("cron cancel-pending-orders", () => {
  it("bez sekretu → 401, nic nie usuwa", async () => {
    const res = await GET(req("Bearer zly"));
    expect(res.status).toBe(401);
    expect(purge).not.toHaveBeenCalled();
    expect(purgeRateLimit).not.toHaveBeenCalled();
    expect(purgeAccessLink).not.toHaveBeenCalled();
    expect(purgeVisits).not.toHaveBeenCalled();
    expect(processOutbox).not.toHaveBeenCalled();
    expect(purgeOutbox).not.toHaveBeenCalled();
    expect(db.rpcCalls).toHaveLength(0);
  });

  it("usuwa stare zamknięte zapytania także, gdy nie ma zamówień do anulowania", async () => {
    const res = await GET(req("Bearer s3cret"));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      cancelled: 0,
      releasedItems: 0,
      ticketPools: {
        expire: { cancelled: 0, releasedItems: 0, mode: "rpc" },
        reconcile: { events: 0, drifted: 0, fixed: 0, held: 0 },
      },
      inquiriesDeleted: 3,
      emailOutbox: { sent: 2, failed: 0, retried: 1 },
    });
    expect(purge).toHaveBeenCalledTimes(1);
    expect(purgeRateLimit).toHaveBeenCalledTimes(1);
    // Stare wiersze limitu „Wejdź ponownie” sprząta cron, nie żądanie uczestnika.
    expect(purgeAccessLink).toHaveBeenCalledTimes(1);
    expect(purgeVisits).toHaveBeenCalledTimes(1);
  });

  it("dosyła zaległe maile z kolejki (do 50) i sprząta stare wpisy kolejki", async () => {
    await GET(req("Bearer s3cret"));
    expect(processOutbox).toHaveBeenCalledTimes(1);
    expect(processOutbox.mock.calls[0][0]).toMatchObject({ limit: 50 });
    expect(purgeOutbox).toHaveBeenCalledTimes(1);
  });

  it("błąd kolejki maili nie przerywa crona", async () => {
    outbox.fail = true;
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    const res = await GET(req("Bearer s3cret"));
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ cancelled: 0, emailOutbox: { error: "outbox_failed" } });
    expect(purgeOutbox).toHaveBeenCalledTimes(1);
    spy.mockRestore();
  });
});

describe("cron: pula biletów (expire_pending_orders + reconcile_ticket_pools)", () => {
  it("anuluje porzucone zamówienia atomowo w SQL, partiami aż do niepełnej partii; bez odczytu tabel", async () => {
    const batches = [expireRow(EXPIRE_BATCH, EXPIRE_BATCH, ["tt1"]), expireRow(3, 4, ["tt1", "tt2"])];
    db.rpc.expire_pending_orders = () => batches.shift() ?? expireRow(0, 0);
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    const res = await GET(req("Bearer s3cret"));
    const body = await res.json();
    expect(body).toMatchObject({ cancelled: EXPIRE_BATCH + 3, releasedItems: EXPIRE_BATCH + 4 });
    expect(body.ticketPools.expire.mode).toBe("rpc");
    const expireCalls = db.rpcCalls.filter((c) => c.fn === "expire_pending_orders");
    expect(expireCalls).toHaveLength(2);
    expect(expireCalls[0].args).toEqual({ p_limit: EXPIRE_BATCH });
    // Bez pętli po zamówieniach i bez unreserve z TypeScriptu.
    expect(db.tableCalls).toHaveLength(0);
    expect(db.rpcCalls.map((c) => c.fn)).not.toContain("unreserve_ticket_quantity");
    // W logu liczby i id typów biletów (bez danych kupujących).
    const lines = log.mock.calls.map((c) => String(c[0])).join("\n");
    expect(lines).toContain("ticket_types=tt1,tt2");
    expect(lines).not.toMatch(/@/);
  });

  it("kontrola licznika po kolei dla aktywnych wydarzeń; raport poprawionych i wstrzymanych typów", async () => {
    db.rpc.ticket_pool_events_to_reconcile = () => ({ data: [{ event_id: "ev1" }, { event_id: "ev2" }], error: null });
    db.rpc.reconcile_ticket_pools = (args) =>
      args.p_event_id === "ev1"
        ? {
            data: [
              { ticket_type_id: "tt1", event_id: "ev1", stored: 3, recounted: 5, fixed: true },
              { ticket_type_id: "tt2", event_id: "ev1", stored: 7, recounted: 6, fixed: false },
            ],
            error: null,
          }
        : { data: [], error: null };
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    const body = await (await GET(req("Bearer s3cret"))).json();
    expect(body.ticketPools.reconcile).toEqual({ events: 2, drifted: 2, fixed: 1, held: 1 });
    expect(db.rpcCalls.filter((c) => c.fn === "reconcile_ticket_pools").map((c) => c.args)).toEqual([
      { p_event_id: "ev1", p_fix: true },
      { p_event_id: "ev2", p_fix: true },
    ]);
    // Najpierw wygaszenie zamówień, potem kontrola licznika.
    const order = db.rpcCalls.map((c) => c.fn);
    expect(order.indexOf("expire_pending_orders")).toBeLessThan(order.indexOf("reconcile_ticket_pools"));
    const lines = log.mock.calls.map((c) => String(c[0])).join("\n");
    expect(lines).toContain("fixed=tt1:3->5");
    expect(lines).toContain("held=tt2:7/6");
  });

  it("błąd kontroli jednego wydarzenia nie zatrzymuje pozostałych", async () => {
    db.rpc.ticket_pool_events_to_reconcile = () => ({ data: [{ event_id: "ev1" }, { event_id: "ev2" }], error: null });
    db.rpc.reconcile_ticket_pools = (args) =>
      args.p_event_id === "ev1" ? { data: null, error: { code: "55P03" } } : { data: [], error: null };
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    const body = await (await GET(req("Bearer s3cret"))).json();
    expect(body.ticketPools.reconcile).toMatchObject({ events: 1, error: "55P03" });
    expect(err.mock.calls.map((c) => String(c[0])).join("\n")).toContain("code 55P03");
  });

  it("bez migracji: dotychczasowa pętla (status, potem zwolnienie miejsc po pozycjach), kontrola pominięta", async () => {
    db.rpc = {
      unreserve_ticket_quantity: () => ({ data: null, error: null }),
    };
    db.tables.orders = (op) =>
      op === "select" ? { data: [{ id: "o1" }, { id: "o2" }], error: null } : { data: { id: "o1" }, error: null };
    db.tables.order_items = () => ({ data: [{ ticket_type_id: "tt1", quantity: 2 }], error: null });
    vi.spyOn(console, "log").mockImplementation(() => {});
    const body = await (await GET(req("Bearer s3cret"))).json();
    expect(body).toMatchObject({ cancelled: 2, releasedItems: 2 });
    expect(body.ticketPools.expire.mode).toBe("legacy");
    expect(body.ticketPools.reconcile).toMatchObject({ skipped: true });
    // Filtr jak dotąd: pending, starsze niż 20 min, płatność P24.
    expect(db.tableCalls[0]).toMatch(/^orders:select:eq:status=pending,lt:created_at=.+,like:p24_session_id=p24_%$/);
    const unreserves = db.rpcCalls.filter((c) => c.fn === "unreserve_ticket_quantity");
    expect(unreserves).toEqual([
      { fn: "unreserve_ticket_quantity", args: { p_ticket_type_id: "tt1", p_quantity: 2 } },
      { fn: "unreserve_ticket_quantity", args: { p_ticket_type_id: "tt1", p_quantity: 2 } },
    ]);
  });

  it("błąd bazy przy wygaszaniu: kod w odpowiedzi i logu, reszta crona działa", async () => {
    db.rpc.expire_pending_orders = () => ({ data: null, error: { code: "57014" } });
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    const res = await GET(req("Bearer s3cret"));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.ticketPools.expire).toEqual({ cancelled: 0, releasedItems: 0, mode: "rpc", error: "57014" });
    expect(db.tableCalls).toHaveLength(0);
    expect(purge).toHaveBeenCalledTimes(1);
    expect(processOutbox).toHaveBeenCalledTimes(1);
    expect(err.mock.calls.map((c) => String(c[0])).join("\n")).toContain("code 57014");
  });
});
