import { beforeEach, describe, expect, it, vi } from "vitest";
import { createDbMock } from "@/lib/__tests__/helpers/db-mock";

// Limit osób z biletem partnera — ustawia organizator (getOwnEvent + partner_portal + partner w wydarzeniu).

const db = createDbMock();
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("next/headers", () => ({ headers: async () => new Headers() }));
vi.mock("@/lib/request-origin", () => ({ getOrigin: () => "https://test" }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => db.client }));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => db.client }));
vi.mock("@/lib/public-event-tags", () => ({ invalidatePublicEvent: vi.fn() }));
vi.mock("@/lib/email/partner-invite", () => ({ sendPartnerInviteEmail: vi.fn(async () => {}) }));

const EVENT = "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee";
const PARTNER = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const OTHER_EVENT_PARTNER = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";

const auth = { ownsEvent: true, planOk: true };
vi.mock("@/lib/events", () => ({
  getOwnEvent: async () => (auth.ownsEvent ? { id: EVENT, organization_id: "org1", name: "Targi", timezone: "Europe/Warsaw" } : null),
}));
vi.mock("@/lib/entitlements", () => ({
  featureGate: async () => (auth.planOk ? { ok: true } : { ok: false, message: "Panel partnera jest dostępny w planie Business i wyższych." }),
}));

const { setPartnerAttendeeQuota } = await import("../actions");
const idle = { status: "idle" as const };
const fd = (quota: string) => {
  const f = new FormData();
  f.set("attendee_quota", quota);
  return f;
};

beforeEach(() => {
  db.reset();
  auth.ownsEvent = true;
  auth.planOk = true;
  db.results["partners:select"] = (c) => {
    const id = c.filters.find(([k]) => k === "id")?.[1];
    return { data: id === PARTNER ? { id: PARTNER, name: "Firma A" } : null, error: null };
  };
});

describe("limit osób partnera", () => {
  it("zapis w zakresie partnera i wydarzenia", async () => {
    const res = await setPartnerAttendeeQuota(EVENT, PARTNER, idle, fd("12"));
    expect(res).toMatchObject({ status: "success", message: expect.stringContaining("do 12 os.") });
    const [upd] = db.writes();
    expect(upd).toMatchObject({ table: "partners", op: "update", payload: { attendee_quota: 12 } });
    expect(upd.filters).toEqual(expect.arrayContaining([["id", PARTNER], ["event_id", EVENT]]));
  });

  it("0 = partner nie może dodawać", async () => {
    const res = await setPartnerAttendeeQuota(EVENT, PARTNER, idle, fd("0"));
    expect(res.message).toMatch(/nie może dodawać/);
  });

  it("poza zakresem 0–1000 albo nie liczba: błąd, bez zapisu", async () => {
    for (const v of ["1001", "-3", "abc", ""]) {
      const res = await setPartnerAttendeeQuota(EVENT, PARTNER, idle, fd(v));
      expect(res.status).toBe("error");
    }
    expect(db.writes()).toEqual([]);
  });

  it("cudze wydarzenie, partner z innego wydarzenia albo plan bez panelu partnera: bez zapisu", async () => {
    auth.ownsEvent = false;
    expect((await setPartnerAttendeeQuota(EVENT, PARTNER, idle, fd("5"))).status).toBe("error");
    auth.ownsEvent = true;
    expect((await setPartnerAttendeeQuota(EVENT, OTHER_EVENT_PARTNER, idle, fd("5"))).status).toBe("error");
    auth.planOk = false;
    expect((await setPartnerAttendeeQuota(EVENT, PARTNER, idle, fd("5"))).status).toBe("error");
    expect(db.writes()).toEqual([]);
  });

  it("baza bez migracji (brak kolumny): komunikat zamiast błędu", async () => {
    db.results["partners:update"] = () => ({ data: null, error: { code: "PGRST204" } });
    const res = await setPartnerAttendeeQuota(EVENT, PARTNER, idle, fd("5"));
    expect(res).toMatchObject({ status: "error", message: expect.stringMatching(/nie są jeszcze dostępne/) });
  });
});
