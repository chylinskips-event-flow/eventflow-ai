import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("next/cache", () => ({ unstable_cache: (fn: unknown) => fn }));
const db = {
  event: null as null | Record<string, unknown>,
  eventError: null as null | { code: string },
  session: null as null | Record<string, unknown>,
  sessionError: null as null | { code: string },
  liveQa: true,
};
vi.mock("@/lib/entitlements", () => ({ hasFeature: async () => db.liveQa }));
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    from: (table: string) => {
      const b = {
        select: () => b,
        eq: () => b,
        is: () => b,
        maybeSingle: async () =>
          table === "events" ? { data: db.event, error: db.eventError } : { data: db.session, error: db.sessionError },
      };
      return b;
    },
  }),
}));

const sharedRead = vi.fn(async (_sessionId: string, asOf: string) => ({ asOf, questions: [], poll: null }));
vi.mock("@/lib/engagement", () => ({ readSessionSharedState: (id: string, asOf: string) => sharedRead(id, asOf) }));
const { readSessionAccess, readSessionLive } = await import("@/lib/engagement-live");

beforeEach(() => {
  db.event = { id: "ev1", organization_id: "org1", status: "live", program_hidden: false };
  db.eventError = null;
  db.session = {
    id: "s1",
    starts_at: null,
    questions_enabled: null,
    session_speakers: [{ speakers: { id: "sp1", first_name: "Jan", last_name: "Kowalski" } }, { speakers: null }],
  };
  db.sessionError = null;
  db.liveQa = true;
});

describe("readSessionAccess", () => {
  it("wydarzenie, sesja (pytania domyślnie włączone), prelegenci i funkcja Q&A", async () => {
    expect(await readSessionAccess("konf", "s1")).toEqual({
      event: { id: "ev1", organization_id: "org1", status: "live" },
      session: {
        id: "s1",
        starts_at: null,
        ends_at: null,
        questions_enabled: true,
        speakers: [{ id: "sp1", name: "Jan Kowalski" }],
      },
      liveQa: true,
    });
  });

  it("godziny sesji (początek i koniec) — do rytmu odświeżania w migawce …/state", async () => {
    db.session = { ...db.session, starts_at: "2026-12-20T09:00:00Z", ends_at: "2026-12-20T10:00:00Z" };
    expect((await readSessionAccess("konf", "s1"))?.session).toMatchObject({
      starts_at: "2026-12-20T09:00:00Z",
      ends_at: "2026-12-20T10:00:00Z",
    });
  });

  it("brak wydarzenia, program przed premierą albo brak sesji: null", async () => {
    db.event = null;
    expect(await readSessionAccess("konf", "s1")).toBeNull();
    db.event = { id: "ev1", organization_id: "org1", status: "live", program_hidden: true };
    expect(await readSessionAccess("konf", "s1")).toBeNull();
    db.event = { id: "ev1", organization_id: "org1", status: "live", program_hidden: false };
    db.session = null;
    expect(await readSessionAccess("konf", "s1")).toBeNull();
  });

  it("odświeżanie: dostęp i pytania z jedną chwilą odczytu; „nie ma” i brak Q&A jako wartość, bez czytania pytań", async () => {
    sharedRead.mockClear();
    const live = await readSessionLive("konf", "s1");
    expect(live.access?.session.id).toBe("s1");
    expect(live.shared?.asOf).toBe(live.asOf);
    db.session = null;
    expect(await readSessionLive("konf", "s1")).toMatchObject({ access: null, shared: null });
    db.session = { id: "s1", starts_at: null, questions_enabled: true, session_speakers: [] };
    db.liveQa = false;
    expect(await readSessionLive("konf", "s1")).toMatchObject({ shared: null });
    expect(sharedRead).toHaveBeenCalledTimes(1);
    db.sessionError = { code: "57014" };
    await expect(readSessionLive("konf", "s1")).rejects.toThrow("session read failed");
  });

  it("błąd bazy rzuca (cache nie zapamięta fałszywego „nie ma”)", async () => {
    db.eventError = { code: "57014" };
    await expect(readSessionAccess("konf", "s1")).rejects.toThrow();
    db.eventError = null;
    db.sessionError = { code: "57014" };
    await expect(readSessionAccess("konf", "s1")).rejects.toThrow();
  });
});
