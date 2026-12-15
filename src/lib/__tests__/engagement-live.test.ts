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

const { readSessionAccess, getSessionAccessCached } = await import("@/lib/engagement-live");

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
      session: { id: "s1", starts_at: null, questions_enabled: true, speakers: [{ id: "sp1", name: "Jan Kowalski" }] },
      liveQa: true,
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

  it("wersja do odświeżania: „nie ma” zwraca null (nie zapamiętane), błąd bazy rzuca", async () => {
    db.session = null;
    expect(await getSessionAccessCached("konf", "s1")).toBeNull();
    db.sessionError = { code: "57014" };
    await expect(getSessionAccessCached("konf", "s1")).rejects.toThrow("session read failed");
  });

  it("błąd bazy rzuca (cache nie zapamięta fałszywego „nie ma”)", async () => {
    db.eventError = { code: "57014" };
    await expect(readSessionAccess("konf", "s1")).rejects.toThrow();
    db.eventError = null;
    db.sessionError = { code: "57014" };
    await expect(readSessionAccess("konf", "s1")).rejects.toThrow();
  });
});
