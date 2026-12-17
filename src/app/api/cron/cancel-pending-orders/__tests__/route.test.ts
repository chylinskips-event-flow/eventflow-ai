import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const purge = vi.fn(async () => 3);
vi.mock("@/lib/sales-inquiry-retention", () => ({ purgeClosedInquiries: () => purge() }));
vi.mock("@/lib/usage-limits", () => ({ purgeOldUsageCounters: async () => {} }));
const purgeRateLimit = vi.fn(async () => {});
vi.mock("@/lib/registration-rate-limit", () => ({ purgeOldRateLimitHits: () => purgeRateLimit() }));
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => {
    const q = {
      select: () => q,
      eq: () => q,
      lt: () => q,
      like: async () => ({ data: [] }),
    };
    return { from: () => q };
  },
}));

const { GET } = await import("../route");
const { NextRequest } = await import("next/server");

const req = (auth?: string) =>
  new NextRequest("https://eventro.pl/api/cron/cancel-pending-orders", auth ? { headers: { authorization: auth } } : {});

beforeEach(() => {
  purge.mockClear();
  purgeRateLimit.mockClear();
  vi.stubEnv("CRON_SECRET", "s3cret");
});
afterEach(() => vi.unstubAllEnvs());

describe("cron cancel-pending-orders", () => {
  it("bez sekretu → 401, nic nie usuwa", async () => {
    const res = await GET(req("Bearer zly"));
    expect(res.status).toBe(401);
    expect(purge).not.toHaveBeenCalled();
    expect(purgeRateLimit).not.toHaveBeenCalled();
  });

  it("usuwa stare zamknięte zapytania także, gdy nie ma zamówień do anulowania", async () => {
    const res = await GET(req("Bearer s3cret"));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ cancelled: 0, inquiriesDeleted: 3 });
    expect(purge).toHaveBeenCalledTimes(1);
    expect(purgeRateLimit).toHaveBeenCalledTimes(1);
  });
});
