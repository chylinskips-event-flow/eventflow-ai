import { beforeEach, describe, expect, it, vi } from "vitest";
import { generateApiKey } from "@/lib/api-core";

const state = {
  key: null as null | { id: string; organization_id: string; can_write: boolean; last_used_at: string | null },
  suspended: false,
  api: true,
  daily: true,
  lookups: [] as [string, unknown][],
};
vi.mock("@/lib/entitlements", () => ({ hasFeature: async () => state.api }));
vi.mock("@/lib/usage-limits", () => ({
  DAILY_LIMITS: { api_requests: 20000 },
  consumeDailyUsage: async () => state.daily,
}));
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    from: (table: string) => {
      const q = {
        select: () => q,
        eq: (c: string, v: unknown) => (table === "organization_api_keys" && state.lookups.push([c, v]), q),
        is: () => q,
        update: () => q,
        then: (ok: (v: unknown) => void) => ok({ error: null }),
        maybeSingle: async () =>
          table === "organization_api_keys"
            ? { data: state.key, error: null }
            : { data: state.suspended ? { organization_id: "o1" } : null, error: null },
      };
      return q;
    },
  }),
}));

const { authenticateApi } = await import("@/lib/api-auth");
const { key } = generateApiKey();
const req = (auth?: string) => new Request("https://eventro.pl/api/v1/events", { headers: auth ? { authorization: auth } : {} });

beforeEach(() => {
  state.key = { id: "k1", organization_id: "o1", can_write: false, last_used_at: null };
  state.suspended = false;
  state.api = true;
  state.lookups = [];
});

async function status(p: ReturnType<typeof authenticateApi>) {
  const r = await p;
  return r.ok ? 200 : r.response.status;
}

describe("authenticateApi", () => {
  it("poprawny klucz → kontekst organizacji; szukamy po skrócie, nie po kluczu", async () => {
    const r = await authenticateApi(req(`Bearer ${key}`));
    expect(r).toEqual({ ok: true, ctx: { keyId: "k1", organizationId: "o1", canWrite: false } });
    expect(state.lookups[0][0]).toBe("key_hash");
    expect(state.lookups[0][1]).not.toBe(key);
  });

  it("brak, zły format albo nieznany klucz → 401", async () => {
    expect(await status(authenticateApi(req()))).toBe(401);
    expect(await status(authenticateApi(req("Bearer zly")))).toBe(401);
    state.key = null;
    expect(await status(authenticateApi(req(`Bearer ${key}`)))).toBe(401);
  });

  it("wyczerpany dzienny limit zapytań organizacji → 429", async () => {
    state.daily = false;
    const res = await authenticateApi(req(`Bearer ${key}`));
    expect(res.ok ? null : res.response.status).toBe(429);
    state.daily = true;
  });

  it("pakiet bez API, zawieszone konto, zapis kluczem tylko do odczytu → 403", async () => {
    state.api = false;
    const plan = await authenticateApi(req(`Bearer ${key}`));
    expect(plan.ok ? null : await plan.response.json()).toMatchObject({ error: { code: "plan_required" } });
    state.api = true;
    state.suspended = true;
    expect(await status(authenticateApi(req(`Bearer ${key}`)))).toBe(403);
    state.suspended = false;
    expect(await status(authenticateApi(req(`Bearer ${key}`), { write: true }))).toBe(403);
    state.key!.can_write = true;
    expect(await status(authenticateApi(req(`Bearer ${key}`), { write: true }))).toBe(200);
  });

  it("ponad 120 zapytań na minutę na klucz → 429 z Retry-After", async () => {
    state.key = { id: "k-limit", organization_id: "o1", can_write: false, last_used_at: new Date().toISOString() };
    for (let i = 0; i < 120; i++) await authenticateApi(req(`Bearer ${key}`));
    const r = await authenticateApi(req(`Bearer ${key}`));
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.response.status).toBe(429);
      expect(Number(r.response.headers.get("retry-after"))).toBeGreaterThan(0);
    }
  });
});
