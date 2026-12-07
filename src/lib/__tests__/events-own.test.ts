import { describe, it, expect, vi, beforeEach } from "vitest";

// getOwnEvent: polityka „public can view published events” obejmuje authenticated,
// więc sam odczyt przez RLS zwróciłby cudzy opublikowany event — wymagane jawne
// sprawdzenie właściciela organizacji.
vi.mock("react", async (orig) => ({ ...(await orig<typeof import("react")>()), cache: <T>(fn: T) => fn }));
vi.mock("@/lib/suspension", () => ({ redirectIfSuspended: async () => {} }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => ({}) }));

const state = {
  event: null as null | { id: string; organization_id: string },
  ownerOrg: null as null | string,
  user: "u1" as string | null,
  /** Właściciel organizacji widocznej przez RLS (domyślnie zalogowany). */
  orgOwner: null as null | string,
};
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    auth: {
      // Podpis tokenu sprawdzony: claims.sub = zalogowany użytkownik.
      getClaims: async () => ({ data: state.user ? { claims: { sub: state.user } } : null, error: null }),
      getUser: async () => ({ data: { user: state.user ? { id: state.user } : null } }),
    },
    from: (table: string) => {
      const filters: Record<string, unknown> = {};
      const b = {
        select: () => b,
        is: () => b,
        eq: (k: string, v: unknown) => ((filters[k] = v), b),
        maybeSingle: async () => {
          if (table === "events") return { data: state.event, error: null };
          // RLS: organizacja widoczna tylko dla właściciela; kod porównuje owner_user_id jawnie.
          const visible = filters.id === state.ownerOrg;
          return { data: visible ? { id: filters.id, owner_user_id: state.orgOwner ?? state.user } : null, error: null };
        },
      };
      return b;
    },
  }),
}));

const { getOwnEvent } = await import("../events");

beforeEach(() => {
  state.event = { id: "ev1", organization_id: "org1" };
  state.ownerOrg = "org1";
  state.user = "u1";
  state.orgOwner = null;
});

describe("getOwnEvent", () => {
  it("właściciel organizacji → event", async () => {
    expect(await getOwnEvent("ev1")).toMatchObject({ id: "ev1" });
  });

  it("cudzy opublikowany event widoczny przez RLS → null", async () => {
    state.ownerOrg = "inna-org";
    expect(await getOwnEvent("ev1")).toBeNull();
  });

  it("organizacja widoczna, ale innego właściciela → null (jawne porównanie, nie tylko RLS)", async () => {
    state.orgOwner = "u2";
    expect(await getOwnEvent("ev1")).toBeNull();
  });

  it("brak zalogowanego użytkownika → null", async () => {
    state.user = null;
    expect(await getOwnEvent("ev1")).toBeNull();
  });

  it("brak eventu → null", async () => {
    state.event = null;
    expect(await getOwnEvent("ev1")).toBeNull();
  });
});
