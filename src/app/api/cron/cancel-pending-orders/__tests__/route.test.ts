import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const purge = vi.fn(async () => 3);
vi.mock("@/lib/sales-inquiry-retention", () => ({ purgeClosedInquiries: () => purge() }));
vi.mock("@/lib/usage-limits", () => ({ purgeOldUsageCounters: async () => {} }));
const purgeRateLimit = vi.fn(async () => {});
vi.mock("@/lib/registration-rate-limit", () => ({ purgeOldRateLimitHits: () => purgeRateLimit() }));
const purgeAccessLink = vi.fn(async () => {});
vi.mock("@/lib/access-link", () => ({ purgeOldAccessLinkRequests: () => purgeAccessLink() }));
const outbox = { fail: false };
const processOutbox = vi.fn(async (_opts: { limit?: number }) => {
  if (outbox.fail) throw new Error("boom");
  return { sent: 2, failed: 0, retried: 1 };
});
const purgeOutbox = vi.fn(async () => {});
vi.mock("@/lib/email/outbox", () => ({
  processOutbox: (opts: { limit?: number }) => processOutbox(opts),
  purgeOldEmailOutbox: () => purgeOutbox(),
}));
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
  purgeAccessLink.mockClear();
  processOutbox.mockClear();
  purgeOutbox.mockClear();
  outbox.fail = false;
  vi.stubEnv("CRON_SECRET", "s3cret");
});
afterEach(() => vi.unstubAllEnvs());

describe("cron cancel-pending-orders", () => {
  it("bez sekretu → 401, nic nie usuwa", async () => {
    const res = await GET(req("Bearer zly"));
    expect(res.status).toBe(401);
    expect(purge).not.toHaveBeenCalled();
    expect(purgeRateLimit).not.toHaveBeenCalled();
    expect(purgeAccessLink).not.toHaveBeenCalled();
    expect(processOutbox).not.toHaveBeenCalled();
    expect(purgeOutbox).not.toHaveBeenCalled();
  });

  it("usuwa stare zamknięte zapytania także, gdy nie ma zamówień do anulowania", async () => {
    const res = await GET(req("Bearer s3cret"));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      cancelled: 0,
      inquiriesDeleted: 3,
      emailOutbox: { sent: 2, failed: 0, retried: 1 },
    });
    expect(purge).toHaveBeenCalledTimes(1);
    expect(purgeRateLimit).toHaveBeenCalledTimes(1);
    // Stare wiersze limitu „Wejdź ponownie” sprząta cron, nie żądanie uczestnika.
    expect(purgeAccessLink).toHaveBeenCalledTimes(1);
  });

  it("dosyła zaległe maile z kolejki (do 50) i sprząta stare wpisy kolejki", async () => {
    await GET(req("Bearer s3cret"));
    expect(processOutbox).toHaveBeenCalledTimes(1);
    expect(processOutbox.mock.calls[0][0]).toMatchObject({ limit: 50 });
    expect(purgeOutbox).toHaveBeenCalledTimes(1);
  });

  it("błąd kolejki maili nie przerywa crona", async () => {
    outbox.fail = true;
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    const res = await GET(req("Bearer s3cret"));
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ cancelled: 0, emailOutbox: { error: "outbox_failed" } });
    expect(purgeOutbox).toHaveBeenCalledTimes(1);
    spy.mockRestore();
  });
});
