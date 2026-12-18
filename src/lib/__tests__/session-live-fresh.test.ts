import { describe, expect, it, vi } from "vitest";

// Strona sesji: wpis cache sali starszy niż 2 × LIVE_TTL_S (stale-while-revalidate po ciszy) jest
// pomijany na rzecz świeżego odczytu.
vi.mock("next/cache", () => ({ unstable_cache: (fn: () => unknown) => fn, updateTag: vi.fn(), revalidateTag: vi.fn() }));
vi.mock("@/lib/entitlements", () => ({ hasFeature: async () => true }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => ({}) }));
vi.mock("@/lib/engagement", () => ({ readSessionSharedState: vi.fn() }));

const { isSessionLiveFresh, LIVE_TTL_S } = await import("@/lib/engagement-live");

describe("isSessionLiveFresh", () => {
  const t0 = Date.parse("2026-12-20T09:00:00Z");
  const asOf = new Date(t0).toISOString();

  it("do 2 × TTL wpis jest świeży", () => {
    expect(isSessionLiveFresh(asOf, t0)).toBe(true);
    expect(isSessionLiveFresh(asOf, t0 + 2 * LIVE_TTL_S * 1000)).toBe(true);
  });

  it("starszy wpis i niepoprawna data: nie", () => {
    expect(isSessionLiveFresh(asOf, t0 + 2 * LIVE_TTL_S * 1000 + 1)).toBe(false);
    expect(isSessionLiveFresh("nie-data", t0)).toBe(false);
  });
});
