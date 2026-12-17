import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const processOutbox = vi.fn(async (_opts: { limit?: number }) => ({ sent: 3, failed: 1, retried: 0 }));
vi.mock("@/lib/email/outbox", () => ({ processOutbox: (opts: { limit?: number }) => processOutbox(opts) }));

const { GET } = await import("../route");
const { NextRequest } = await import("next/server");

const req = (auth?: string) =>
  new NextRequest("https://eventro.pl/api/cron/email-outbox", auth ? { headers: { authorization: auth } } : {});

beforeEach(() => {
  processOutbox.mockClear();
  vi.stubEnv("CRON_SECRET", "s3cret");
});
afterEach(() => vi.unstubAllEnvs());

describe("cron email-outbox (ręczny drenaż kolejki maili)", () => {
  it("bez sekretu → 401, nic nie wysyła", async () => {
    expect((await GET(req())).status).toBe(401);
    expect((await GET(req("Bearer zly"))).status).toBe(401);
    expect(processOutbox).not.toHaveBeenCalled();
  });

  it("brak CRON_SECRET w env → 401", async () => {
    vi.stubEnv("CRON_SECRET", "");
    expect((await GET(req("Bearer "))).status).toBe(401);
    expect(processOutbox).not.toHaveBeenCalled();
  });

  it("z sekretem: dosyła do 50 zaległych i zwraca wynik", async () => {
    const res = await GET(req("Bearer s3cret"));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ sent: 3, failed: 1, retried: 0 });
    expect(processOutbox.mock.calls[0][0]).toMatchObject({ limit: 50 });
  });
});
