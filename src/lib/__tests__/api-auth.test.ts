import { beforeEach, describe, expect, it, vi } from "vitest";
import { generateApiKey } from "@/lib/api-core";

const state = {
  key: null as null | { id: string; organization_id: string; can_write: boolean; last_used_at: string | null },
  suspended: false,
  api: true,
  daily: true,
  lookups: [] as [string, unknown][],
  /** Wynik RPC try_consume_rate_limit: 0 = zapisano, 1 = limit klucza wyczerpany. */
  rpc: { data: 0 as unknown, error: null as null | { code: string } },
  rpcCalls: [] as { name: string; args: Record<string, unknown> }[],
  updates: [] as Record<string, unknown>[],
  afterTasks: [] as (() => Promise<void> | void)[],
};
vi.mock("next/server", () => ({ after: (task: () => Promise<void> | void) => state.afterTasks.push(task) }));
vi.mock("@/lib/entitlements", () => ({ hasFeature: async () => state.api }));
vi.mock("@/lib/usage-limits", () => ({
  DAILY_LIMITS: { api_requests: 20000 },
  consumeDailyUsage: async () => state.daily,
}));
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    rpc: async (name: string, args: Record<string, unknown>) => {
      state.rpcCalls.push({ name, args });
      return state.rpc;
    },
    from: (table: string) => {
      const q = {
        select: () => q,
        eq: (c: string, v: unknown) => (table === "organization_api_keys" && state.lookups.push([c, v]), q),
        is: () => q,
        update: (v: Record<string, unknown>) => (state.updates.push(v), q),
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
  state.rpc = { data: 0, error: null };
  state.rpcCalls = [];
  state.updates = [];
  state.afterTasks = [];
  vi.restoreAllMocks();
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

  it("limit 120/min na klucz liczony w bazie (wspólny dla instancji), klucz limitu bez surowego id", async () => {
    await authenticateApi(req(`Bearer ${key}`));
    expect(state.rpcCalls).toHaveLength(1);
    const { name, args } = state.rpcCalls[0];
    expect(name).toBe("try_consume_rate_limit");
    expect(args).toMatchObject({ p_scope: "api", p_limits: [120], p_window_seconds: 60 });
    expect(args.p_keys).toHaveLength(1);
    expect(args.p_keys).not.toContain("k1");
  });

  it("wyczerpany limit minutowy → 429 z Retry-After, bez dalszych sprawdzeń", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    state.rpc = { data: 1, error: null };
    const r = await authenticateApi(req(`Bearer ${key}`));
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.response.status).toBe(429);
      expect(Number(r.response.headers.get("retry-after"))).toBeGreaterThan(0);
    }
    expect(state.afterTasks).toHaveLength(0);
  });

  it("błąd bazy przy limicie nie blokuje API (fail-open)", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    state.rpc = { data: null, error: { code: "57014" } };
    expect(await status(authenticateApi(req(`Bearer ${key}`)))).toBe(200);
  });

  it("last_used_at zapisywany po odpowiedzi (after), najwyżej raz na minutę", async () => {
    expect(await status(authenticateApi(req(`Bearer ${key}`)))).toBe(200);
    expect(state.updates).toHaveLength(0);
    expect(state.afterTasks).toHaveLength(1);
    await state.afterTasks[0]();
    expect(state.updates).toHaveLength(1);
    expect(state.updates[0]).toHaveProperty("last_used_at");

    state.afterTasks = [];
    state.key!.last_used_at = new Date().toISOString();
    await authenticateApi(req(`Bearer ${key}`));
    expect(state.afterTasks).toHaveLength(0);
  });
});
