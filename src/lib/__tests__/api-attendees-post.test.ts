import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import type { GuestImportResult } from "@/lib/guest-import";

// POST /api/v1/events/{id}/attendees — wyścig z równoległą rejestracją tego samego adresu.
// Bez bazy: atrapy uwierzytelnienia, importu i odczytu istniejącego uczestnika.

type Row = Record<string, unknown>;

const state = {
  // Kolejne wyniki findExisting (pierwszy — sprawdzenie przed zapisem).
  lookups: [] as (Row | null)[],
  importResult: { ok: true, added: 1, skipped: 0 } as GuestImportResult,
  usageCalls: 0,
  tickets: [] as string[],
};

const EVENT_ID = "11111111-1111-4111-8111-111111111111";
const row = (over: Row = {}): Row => ({
  id: "att-1",
  first_name: "Jan",
  last_name: "Nowak",
  email: "jan@x.pl",
  company: null,
  job_title: null,
  status: "approved",
  checked_in_at: null,
  created_at: "2026-12-01T10:00:00Z",
  imported_at: null,
  ticket_sent_at: null,
  ...over,
});

function lookupBuilder() {
  const b: Record<string, unknown> = {};
  for (const m of ["select", "eq", "in", "ilike", "order", "limit"]) b[m] = () => b;
  b.maybeSingle = async () => ({ data: state.lookups.shift() ?? null, error: null });
  return b;
}

vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => ({ from: () => lookupBuilder() }) }));
vi.mock("@/lib/api-auth", () => ({
  authenticateApi: async () => ({ ok: true, ctx: { keyId: "k", organizationId: "org", canWrite: true } }),
  apiEvent: async () => ({ ok: true, event: { id: EVENT_ID, organization_id: "org", slug: "s", name: "E" } }),
}));
vi.mock("@/lib/duplicate-registration", () => ({ ACTIVE_REGISTRATION_STATUSES: ["pending", "approved"] }));
vi.mock("@/lib/usage-limits", () => ({
  DAILY_LIMITS: { api_ticket_emails: 500 },
  consumeDailyUsage: async () => {
    state.usageCalls++;
    return true;
  },
}));
vi.mock("@/lib/guest-import", () => ({
  importGuests: async () => state.importResult,
  resendTicket: async (_e: unknown, _o: string, id: string) => {
    state.tickets.push(id);
    return { ok: true };
  },
}));

const route = await import("@/app/api/v1/events/[eventId]/attendees/route");

const post = (body: Row = { email: "Jan@x.pl", first_name: "Jan" }) =>
  route.POST(
    new NextRequest(`https://eventro.pl/api/v1/events/${EVENT_ID}/attendees`, {
      method: "POST",
      body: JSON.stringify(body),
      headers: { "Content-Type": "application/json" },
    }),
    { params: Promise.resolve({ eventId: EVENT_ID }) },
  );

beforeEach(() => {
  state.lookups = [];
  state.importResult = { ok: true, added: 1, skipped: 0 };
  state.usageCalls = 0;
  state.tickets = [];
});

describe("POST /attendees", () => {
  it("adres już zapisany przed żądaniem: 200 created:false, limit maili nietknięty", async () => {
    state.lookups = [row({ id: "old" })];
    const res = await post();
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ created: false, ticket_sent: false, data: { id: "old" } });
    expect(state.usageCalls).toBe(0);
  });

  it("konflikt indeksu przy zapisie (wyścig): 200 created:false z uczestnikiem, który wygrał, bez biletu", async () => {
    state.lookups = [null, row({ id: "winner", status: "pending" })];
    state.importResult = { ok: false, error: "Nie udało się dodać gości. Nikt nie został zapisany.", reason: "conflict" };
    const res = await post();
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ created: false, ticket_sent: false, data: { id: "winner", status: "pending" } });
    expect(state.tickets).toEqual([]);
  });

  it("import pominął adres zajęty w międzyczasie (added 0): 200 created:false, nie 201", async () => {
    state.lookups = [null, row({ id: "winner" })];
    state.importResult = { ok: true, added: 0, skipped: 1 };
    const res = await post();
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ created: false, data: { id: "winner" } });
    expect(state.tickets).toEqual([]);
  });

  it("konflikt, ale uczestnika nie da się odczytać: 500", async () => {
    state.lookups = [null, null];
    state.importResult = { ok: false, error: "x", reason: "conflict" };
    const res = await post();
    expect(res.status).toBe(500);
    expect(await res.json()).toMatchObject({ error: { code: "server_error" } });
  });

  it("limit planu rozpoznany po powodzie: 422 limit_reached", async () => {
    state.lookups = [null];
    state.importResult = { ok: false, error: "Import przekroczyłby limit 50 uczestników w Twoim planie.", reason: "limit" };
    const res = await post();
    expect(res.status).toBe(422);
    expect(await res.json()).toMatchObject({ error: { code: "limit_reached" } });
  });

  it("inny błąd zapisu: 500 server_error", async () => {
    state.lookups = [null];
    state.importResult = { ok: false, error: "Nie udało się dodać gości. Nikt nie został zapisany.", reason: "insert" };
    expect((await post()).status).toBe(500);
  });

  it("nowy uczestnik: 201 created:true i bilet", async () => {
    state.lookups = [null, row({ id: "new" })];
    const res = await post();
    expect(res.status).toBe(201);
    expect(await res.json()).toMatchObject({ created: true, ticket_sent: true, data: { id: "new" } });
    expect(state.tickets).toEqual(["new"]);
    expect(state.usageCalls).toBe(1);
  });
});
