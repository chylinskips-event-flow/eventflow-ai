import { describe, it, expect, vi, beforeEach } from "vitest";

// Organizacja i rola zalogowanego: właściciel albo członek zespołu (funkcja current_user_org_role).
vi.mock("react", async (orig) => ({ ...(await orig<typeof import("react")>()), cache: <T>(fn: T) => fn }));
vi.mock("@/lib/suspension", () => ({ redirectIfSuspended: async () => {} }));

const state = { user: "u1" as string | null, rows: [] as { organization_id: string; role: string }[] };
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => {
    const filters: Record<string, unknown> = {};
    const q = {
      from: () => q,
      select: () => q,
      eq: (k: string, v: unknown) => ((filters[k] = v), q),
      maybeSingle: async () => ({ data: { id: filters.id, name: "Org" }, error: null }),
    };
    return {
      auth: {
        getClaims: async () => ({ data: state.user ? { claims: { sub: state.user } } : null, error: null }),
        getUser: async () => ({ data: { user: state.user ? { id: state.user } : null } }),
      },
      rpc: async () => ({ data: state.rows, error: null }),
      ...q,
    };
  },
}));

const { getOwnOrganization, getCurrentMembership } = await import("../organizations");

beforeEach(() => {
  state.user = "u1";
  state.rows = [{ organization_id: "org1", role: "owner" }];
});

describe("getOwnOrganization", () => {
  it("właściciel → organizacja z rolą", async () => {
    expect(await getOwnOrganization("owner")).toMatchObject({ id: "org1", role: "owner" });
  });

  it("organizator z zespołu: panel tak, plan i zespół nie", async () => {
    state.rows = [{ organization_id: "org1", role: "organizer" }];
    expect(await getOwnOrganization()).toMatchObject({ id: "org1", role: "organizer" });
    expect(await getOwnOrganization("owner")).toBeNull();
  });

  it("recepcja: domyślnie brak, tylko jawnie dopuszczona", async () => {
    state.rows = [{ organization_id: "org1", role: "reception" }];
    expect(await getOwnOrganization()).toBeNull();
    expect(await getOwnOrganization("reception")).toMatchObject({ role: "reception" });
  });

  it("bez organizacji albo bez sesji → null", async () => {
    state.rows = [];
    expect(await getCurrentMembership()).toBeNull();
    state.user = null;
    expect(await getCurrentMembership()).toBeNull();
  });

  it("nieznana rola z bazy → null", async () => {
    state.rows = [{ organization_id: "org1", role: "admin" }];
    expect(await getCurrentMembership()).toBeNull();
  });
});
