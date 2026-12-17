import { beforeEach, describe, expect, it, vi } from "vitest";

// Sprzątanie wierszy limitu „Wejdź ponownie” przeniesione z żądania uczestnika do codziennego crona.

const calls: { table: string; filters: [string, unknown][] }[] = [];
const result: { error: { code?: string } | null; throws?: boolean } = { error: null };

vi.mock("next/server", () => ({ after: () => {} }));
vi.mock("@/lib/supabase/middleware", () => ({ isEventSuspended: async () => false }));
vi.mock("@/lib/events", () => ({ getEventBySlugForRegistration: async () => null }));
vi.mock("@/lib/request-origin", () => ({ getOrigin: () => "https://eventro.pl" }));
vi.mock("@/lib/email/attendee-access-link", () => ({ sendAttendeeAccessLinkEmail: async () => {} }));
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    from: (table: string) => {
      const call = { table, filters: [] as [string, unknown][] };
      calls.push(call);
      const q = {
        delete: () => q,
        lt: async (k: string, v: unknown) => {
          call.filters.push([`lt:${k}`, v]);
          if (result.throws) throw new Error("network");
          return { error: result.error };
        },
      };
      return q;
    },
  }),
}));

const { purgeOldAccessLinkRequests } = await import("../access-link");

beforeEach(() => {
  calls.length = 0;
  result.error = null;
  result.throws = false;
});

describe("purgeOldAccessLinkRequests", () => {
  it("usuwa wiersze starsze niż doba", async () => {
    await purgeOldAccessLinkRequests(new Date("2026-12-17T12:00:00Z"));
    expect(calls).toEqual([
      { table: "attendee_access_link_requests", filters: [["lt:created_at", "2026-12-16T12:00:00.000Z"]] },
    ]);
  });

  it("brak tabeli: ostrzeżenie z kodem, bez wyjątku", async () => {
    result.error = { code: "42P01" };
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    await expect(purgeOldAccessLinkRequests()).resolves.toBeUndefined();
    expect(warn.mock.calls[0][0]).toContain("42P01");
    warn.mockRestore();
  });

  it("inny błąd albo wyjątek: log z kodem, bez wyjątku (cron działa dalej)", async () => {
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    result.error = { code: "57014" };
    await expect(purgeOldAccessLinkRequests()).resolves.toBeUndefined();
    result.error = null;
    result.throws = true;
    await expect(purgeOldAccessLinkRequests()).resolves.toBeUndefined();
    expect(err.mock.calls.map((c) => c.join(" "))).toEqual([
      "[access-link] purge failed (57014)",
      "[access-link] purge failed: Error",
    ]);
    err.mockRestore();
  });
});
