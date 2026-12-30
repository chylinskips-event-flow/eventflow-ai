import { beforeEach, describe, expect, it, vi } from "vitest";

class Redirect extends Error {
  constructor(public url: string) {
    super(url);
  }
}
vi.mock("next/navigation", () => ({
  redirect: (url: string) => {
    throw new Redirect(url);
  },
}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

const EVENT = {
  id: "e0000000-0000-4000-8000-000000000001",
  organization_id: "o0000000-0000-4000-8000-000000000001",
  name: "Forum 2026",
  slug: "forum-2026",
  starts_at: "2026-05-10T06:00:00Z",
  ends_at: "2026-05-10T15:00:00Z",
  timezone: "Europe/Warsaw",
  series_id: null as string | null,
};
const state = { event: { ...EVENT } as typeof EVENT | null, gate: true, maxEvents: null as number | null, slugTaken: false };

vi.mock("@/lib/events", () => ({ getOwnEvent: async () => state.event, getOwnEventOrgWide: async () => state.event }));
vi.mock("@/lib/entitlements", () => ({
  featureGate: async () => (state.gate ? { ok: true } : { ok: false, message: "Serie — dostępne w pakiecie Enterprise." }),
  getLimit: async () => state.maxEvents,
}));
vi.mock("@/lib/event-slug", () => ({
  checkEventSlug: async () => (state.slugTaken ? { status: "taken", suggestion: "forum-2027-2" } : { status: "available" }),
  suggestEventSlug: async () => "forum-2027-2",
  takenSlugMessage: (s: string | null) => `Adres zajęty${s ? `, wolny: ${s}` : ""}`,
}));
const copyAssets = vi.fn(async () => 0);
vi.mock("@/lib/event-series-assets", () => ({ copyEditionAssets: (...a: unknown[]) => copyAssets(...(a as [])) }));

type Op = { table: string; op: string; payload?: unknown; filters: [string, unknown][] };
const ops: Op[] = [];
type RpcResult = { data: string | null; error: null | { code?: string; message: string } };
const rpc = vi.fn<(fn: string, args: Record<string, unknown>) => Promise<RpcResult>>(async () => ({
  data: "e0000000-0000-4000-8000-000000000002",
  error: null,
}));
const rows: Record<string, unknown> = {};
let activeCount = 0;
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    rpc: (fn: string, args: Record<string, unknown>) => rpc(fn, args),
    from: (table: string) => {
      const op: Op = { table, op: "select", filters: [] };
      const q: Record<string, unknown> = {
        select: (_c?: string, opts?: { head?: boolean }) => {
          if (opts?.head) op.op = "count";
          return q;
        },
        insert: (payload: unknown) => ((op.op = "insert"), (op.payload = payload), q),
        update: (payload: unknown) => ((op.op = "update"), (op.payload = payload), q),
        delete: () => ((op.op = "delete"), q),
        eq: (c: string, v: unknown) => (op.filters.push([c, v]), q),
        is: () => q,
        in: () => q,
        neq: () => q,
        maybeSingle: async () => (ops.push(op), { data: rows[table] ?? null, error: null }),
        single: async () => (ops.push(op), { data: { id: "s0000000-0000-4000-8000-000000000001" }, error: null }),
        then: (resolve: (v: unknown) => void) => {
          ops.push(op);
          resolve(op.op === "count" ? { count: activeCount, error: null } : { data: null, error: null });
        },
      };
      return q;
    },
  }),
}));

const actions = await import("../actions");
const idle = { status: "idle" as const };

function form(values: Record<string, string>) {
  const fd = new FormData();
  for (const [k, v] of Object.entries(values)) fd.set(k, v);
  return fd;
}
const valid = {
  name: "Forum 2027",
  slug: "forum-2027",
  starts_at: "2027-05-10T08:00",
  ends_at: "2027-05-10T17:00",
  copy_tickets: "on",
  copy_agenda: "on",
};

async function run<T>(p: Promise<T>): Promise<T | string> {
  try {
    return await p;
  } catch (e) {
    if (e instanceof Redirect) return e.url;
    throw e;
  }
}

beforeEach(() => {
  ops.length = 0;
  rpc.mockClear();
  copyAssets.mockClear();
  for (const k of Object.keys(rows)) delete rows[k];
  state.event = { ...EVENT };
  state.gate = true;
  state.maxEvents = null;
  state.slugTaken = false;
  activeCount = 0;
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("createNextEdition", () => {
  it("kopiuje w bazie z wybranymi opcjami, kopiuje pliki i przechodzi do nowej edycji", async () => {
    const res = await run(actions.createNextEdition(EVENT.id, idle, form(valid)));
    expect(res).toBe("/admin/events/e0000000-0000-4000-8000-000000000002/edycje?utworzono=1");
    expect(rpc).toHaveBeenCalledWith("clone_event_edition", expect.objectContaining({
      p_source_id: EVENT.id,
      p_name: "Forum 2027",
      p_slug: "forum-2027",
      p_starts_at: "2027-05-10T06:00:00.000Z",
      p_ends_at: "2027-05-10T15:00:00.000Z",
      p_series_name: "Forum",
      p_options: expect.objectContaining({ tickets: true, agenda: true, partners: false }),
    }));
    expect(copyAssets).toHaveBeenCalledWith(EVENT.id, "e0000000-0000-4000-8000-000000000002");
  });

  it("kopiuje ustawienia opłaty za nieobecność; bez kolumn w bazie nie próbuje", async () => {
    const copied = () => ops.filter((o) => o.op === "update" && "registration_invoice" in (o.payload as object));
    await run(actions.createNextEdition(EVENT.id, idle, form(valid)));
    expect(copied()).toHaveLength(0);
    state.event = { ...EVENT, no_show_fee_net: 25000, free_cancel_days: 5, registration_invoice: "required" } as typeof EVENT;
    await run(actions.createNextEdition(EVENT.id, idle, form(valid)));
    expect(copied()).toEqual([
      expect.objectContaining({
        table: "events",
        payload: { no_show_fee_net: 25000, free_cancel_days: 5, registration_invoice: "required" },
        filters: [["id", "e0000000-0000-4000-8000-000000000002"]],
      }),
    ]);
  });

  it("bez funkcji w pakiecie albo cudze wydarzenie → błąd bez kopii", async () => {
    state.gate = false;
    expect(await run(actions.createNextEdition(EVENT.id, idle, form(valid)))).toMatchObject({ status: "error", message: expect.stringContaining("Enterprise") });
    state.gate = true;
    state.event = null;
    expect(await run(actions.createNextEdition(EVENT.id, idle, form(valid)))).toMatchObject({ status: "error" });
    expect(rpc).not.toHaveBeenCalled();
  });

  it("walidacja: koniec przed początkiem, zajęty adres, limit wydarzeń", async () => {
    expect(await run(actions.createNextEdition(EVENT.id, idle, form({ ...valid, ends_at: "2027-05-10T07:00" })))).toMatchObject({ field: "ends_at" });
    state.slugTaken = true;
    expect(await run(actions.createNextEdition(EVENT.id, idle, form(valid)))).toMatchObject({ field: "slug", message: expect.stringContaining("forum-2027-2") });
    state.slugTaken = false;
    state.maxEvents = 2;
    activeCount = 2;
    expect(await run(actions.createNextEdition(EVENT.id, idle, form(valid)))).toMatchObject({ status: "error", message: expect.stringContaining("2 aktywne") });
    expect(rpc).not.toHaveBeenCalled();
  });

  it("wyścig o adres (23505) → komunikat z propozycją", async () => {
    rpc.mockResolvedValueOnce({ data: null, error: { code: "23505", message: "dup" } });
    expect(await run(actions.createNextEdition(EVENT.id, idle, form(valid)))).toMatchObject({ field: "slug" });
  });
});

describe("attachEventToSeries / leaveSeries", () => {
  const OTHER = "e0000000-0000-4000-8000-000000000009";

  it("tworzy serię i dołącza wydarzenie tej samej organizacji", async () => {
    rows.events = { id: OTHER, series_id: null };
    const res = await actions.attachEventToSeries(EVENT.id, idle, form({ event_id: OTHER }));
    expect(res).toMatchObject({ status: "success" });
    const lookup = ops.find((o) => o.table === "events" && o.op === "select");
    expect(lookup?.filters).toEqual(expect.arrayContaining([["id", OTHER], ["organization_id", EVENT.organization_id]]));
    expect(ops.find((o) => o.table === "event_series" && o.op === "insert")?.payload).toEqual({
      organization_id: EVENT.organization_id,
      name: "Forum",
    });
    const updates = ops.filter((o) => o.table === "events" && o.op === "update");
    expect(updates.map((u) => u.filters[0])).toEqual([["id", EVENT.id], ["id", OTHER]]);
  });

  it("wydarzenie spoza organizacji albo już w serii → błąd", async () => {
    expect(await actions.attachEventToSeries(EVENT.id, idle, form({ event_id: OTHER }))).toMatchObject({ field: "event" });
    rows.events = { id: OTHER, series_id: "s1" };
    expect(await actions.attachEventToSeries(EVENT.id, idle, form({ event_id: OTHER }))).toMatchObject({ field: "event" });
  });

  it("odłączenie: ostatnie wydarzenie usuwa pustą serię", async () => {
    state.event = { ...EVENT, series_id: "s0000000-0000-4000-8000-000000000001" };
    activeCount = 0;
    expect(await actions.leaveSeries(EVENT.id)).toMatchObject({ status: "success" });
    expect(ops.find((o) => o.table === "event_series" && o.op === "delete")).toBeTruthy();
  });
});
