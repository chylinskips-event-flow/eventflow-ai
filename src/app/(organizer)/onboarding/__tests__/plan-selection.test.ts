import { beforeEach, describe, expect, it, vi } from "vitest";

// Rejestracja z pakietem wybranym na cenniku (?plan=): wybór zapisany w plan_selections działa od
// razu, więc cache flag planu organizacji musi zostać wyczyszczony — jak po wyborze w /admin/billing.

const state = { upsertError: null as null | { message: string }, billing: false };
const invalidated: string[] = [];

vi.mock("next/navigation", () => ({
  redirect: (url: string) => {
    throw new Error(`REDIRECT:${url}`);
  },
}));
vi.mock("@/lib/partner-portal", () => ({ getPartnerAccountStatus: async () => "none" }));
vi.mock("@/lib/entitlements", () => ({ isBillingEnabled: () => state.billing }));
vi.mock("@/lib/plans-public", () => ({
  findPublicPlan: async (raw: unknown) => (raw === "pro" ? { key: "pro" } : null),
}));
vi.mock("@/lib/public-event-tags", () => ({
  invalidatePublicOrg: (id: string) => invalidated.push(id),
}));
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    from: () => ({ upsert: async () => ({ error: state.upsertError }) }),
  }),
}));
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    auth: { getUser: async () => ({ data: { user: { id: "u1", email: "anna@firma.pl" } } }) },
    rpc: async () => ({ data: [], error: null }),
    from: () => ({
      insert: async () => ({ error: null }),
      select: () => ({
        eq: () => ({ limit: () => ({ maybeSingle: async () => ({ data: { id: "org1" }, error: null }) }) }),
      }),
    }),
  }),
}));

const { createOrganization } = await import("../actions");
const idle = { status: "idle" as const };
const fd = (plan?: string) => {
  const f = new FormData();
  f.set("name", "Acme");
  if (plan) f.set("plan", plan);
  return f;
};

beforeEach(() => {
  state.upsertError = null;
  state.billing = false;
  invalidated.length = 0;
});

describe("onboarding: pakiet z cennika", () => {
  it("zapisany wybór czyści cache flag planu organizacji", async () => {
    await expect(createOrganization(idle, fd("pro"))).rejects.toThrow("REDIRECT:/admin?pakiet=pro");
    expect(invalidated).toEqual(["org1"]);
  });

  it("błąd zapisu wyboru: bez czyszczenia, powrót do wyboru pakietu", async () => {
    state.upsertError = { message: "boom" };
    vi.spyOn(console, "error").mockImplementation(() => {});
    await expect(createOrganization(idle, fd("pro"))).rejects.toThrow(
      "REDIRECT:/admin/billing?error=selection_failed",
    );
    expect(invalidated).toEqual([]);
  });

  it("bez pakietu albo przy włączonych płatnościach nic się nie zmienia", async () => {
    await expect(createOrganization(idle, fd())).rejects.toThrow("REDIRECT:/admin");
    state.billing = true;
    await expect(createOrganization(idle, fd("pro"))).rejects.toThrow("REDIRECT:/admin/billing?plan=pro");
    expect(invalidated).toEqual([]);
  });
});
