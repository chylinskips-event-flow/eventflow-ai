import { describe, it, expect, vi, beforeEach } from "vitest";

// getOwnEvent: polityka „public can view published events” obejmuje authenticated,
// więc sam odczyt eventu nie wystarcza — wymagane jawne sprawdzenie organizacji i roli
// zalogowanego (właściciel albo członek zespołu).
vi.mock("react", async (orig) => ({ ...(await orig<typeof import("react")>()), cache: <T>(fn: T) => fn }));

const state = {
  event: null as null | { id: string; organization_id: string },
  membership: null as null | { organization: { id: string }; role: "owner" | "organizer" | "reception"; eventIds: string[] | null },
};
vi.mock("@/lib/organizations", () => ({ getCurrentMembership: async () => state.membership }));
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => {
    const b = {
      from: () => b,
      select: () => b,
      eq: () => b,
      is: () => b,
      maybeSingle: async () => ({ data: state.event, error: null }),
    };
    return b;
  },
}));

const { getOwnEvent, getOwnEventOrgWide, isCurrentUserEventOwner } = await import("../events");

beforeEach(() => {
  state.event = { id: "ev1", organization_id: "org1" };
  state.membership = { organization: { id: "org1" }, role: "owner", eventIds: null };
});

describe("getOwnEvent", () => {
  it("właściciel organizacji → event", async () => {
    expect(await getOwnEvent("ev1")).toMatchObject({ id: "ev1" });
  });

  it("organizator z zespołu → event", async () => {
    state.membership!.role = "organizer";
    expect(await getOwnEvent("ev1")).toMatchObject({ id: "ev1" });
  });

  it("recepcja: domyślnie brak dostępu, tylko gdy wywołujący dopuści recepcję", async () => {
    state.membership!.role = "reception";
    expect(await getOwnEvent("ev1")).toBeNull();
    expect(await getOwnEvent("ev1", "reception")).toMatchObject({ id: "ev1" });
  });

  it("event innej organizacji → null", async () => {
    state.membership!.organization.id = "inna-org";
    expect(await getOwnEvent("ev1")).toBeNull();
    expect(await isCurrentUserEventOwner({ organization_id: "org1" })).toBe(false);
  });

  it("brak zalogowanego albo organizacji → null", async () => {
    state.membership = null;
    expect(await getOwnEvent("ev1")).toBeNull();
  });

  it("brak eventu → null", async () => {
    state.event = null;
    expect(await getOwnEvent("ev1")).toBeNull();
  });

  it("dostęp do wybranych wydarzeń: tylko te, bez zmian całej organizacji", async () => {
    state.membership = { organization: { id: "org1" }, role: "organizer", eventIds: ["ev1"] };
    expect(await getOwnEvent("ev1")).toMatchObject({ id: "ev1" });
    expect(await getOwnEventOrgWide("ev1")).toBeNull();
    state.event = { id: "ev2", organization_id: "org1" };
    expect(await getOwnEvent("ev2")).toBeNull();
    expect(await isCurrentUserEventOwner({ id: "ev2", organization_id: "org1" })).toBe(false);
  });

  it("organizator z dostępem do wszystkich wydarzeń zmienia całą organizację", async () => {
    state.membership = { organization: { id: "org1" }, role: "organizer", eventIds: null };
    expect(await getOwnEventOrgWide("ev1")).toMatchObject({ id: "ev1" });
  });
});
