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
vi.mock("next/headers", () => ({ headers: async () => new Headers() }));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => ({}) }));
vi.mock("@/lib/billing", () => ({}));

const state = { org: { id: "org-1" } as { id: string } | null, feature: true };
vi.mock("@/lib/organizations", () => ({ getOwnOrganization: async () => state.org }));
vi.mock("@/lib/entitlements", () => ({
  isBillingEnabled: () => false,
  hasFeature: async (_org: string, feature: string) => feature === "white_label" && state.feature,
}));

const updates: unknown[] = [];
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    from: (table: string) => ({
      update: (payload: unknown) => ({
        eq: async (_col: string, id: string) => (updates.push({ table, payload, id }), { error: null }),
      }),
    }),
  }),
}));

const { setPlatformBranding } = await import("../actions");

function form(hide: string) {
  const fd = new FormData();
  fd.set("hide", hide);
  return fd;
}

async function run(fd: FormData): Promise<string> {
  try {
    await setPlatformBranding(fd);
  } catch (e) {
    if (e instanceof Redirect) return e.url;
    throw e;
  }
  throw new Error("expected redirect");
}

beforeEach(() => {
  updates.length = 0;
  state.org = { id: "org-1" };
  state.feature = true;
});

describe("setPlatformBranding", () => {
  it("ukrywa oznaczenia własnej organizacji, gdy pakiet ma white_label", async () => {
    expect(await run(form("1"))).toBe("/admin/billing?branding=hidden#marka");
    expect(updates).toEqual([{ table: "organizations", payload: { hide_platform_branding: true }, id: "org-1" }]);
  });

  it("bez funkcji w pakiecie — ukrycie odrzucone, przywrócenie dozwolone", async () => {
    state.feature = false;
    expect(await run(form("1"))).toBe("/admin/billing?error=white_label_unavailable");
    expect(updates).toHaveLength(0);
    expect(await run(form("0"))).toBe("/admin/billing?branding=shown#marka");
    expect(updates).toEqual([{ table: "organizations", payload: { hide_platform_branding: false }, id: "org-1" }]);
  });

  it("bez organizacji albo nie właściciel → lista wydarzeń", async () => {
    state.org = null;
    expect(await run(form("1"))).toBe("/admin");
    expect(updates).toHaveLength(0);
  });
});
