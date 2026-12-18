import { beforeEach, describe, expect, it, vi } from "vitest";
import { STATS_RANGES, VISIT_RETENTION_DAYS } from "@/lib/page-visits-core";

// Retencja statystyk strony: codzienny cron usuwa odsłony starsze niż VISIT_RETENTION_DAYS.

const calls: { table: string; filters: [string, unknown][] }[] = [];
const result: { error: { code?: string } | null; throws?: boolean } = { error: null };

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

const { purgeOldPageVisits } = await import("../page-visits");

beforeEach(() => {
  calls.length = 0;
  result.error = null;
  result.throws = false;
});

describe("VISIT_RETENTION_DAYS", () => {
  it("to najdłuższy zakres panelu + 10 dni (dziś 100)", () => {
    expect(VISIT_RETENTION_DAYS).toBe(100);
  });

  it("niezmiennik: retencja dłuższa niż każdy zakres statystyk (z zapasem na strefy czasowe)", () => {
    // Dodanie zakresu 180/365 dni bez podniesienia retencji ucięłoby dane w panelu.
    for (const r of STATS_RANGES) expect(VISIT_RETENTION_DAYS).toBeGreaterThan(r.days + 1);
  });
});

describe("purgeOldPageVisits", () => {
  it("usuwa odsłony starsze niż 100 dni", async () => {
    await purgeOldPageVisits(new Date("2026-12-17T12:00:00Z"));
    expect(calls).toEqual([
      { table: "event_page_visits", filters: [["lt:created_at", "2026-09-08T12:00:00.000Z"]] },
    ]);
  });

  it("nie rusza wierszy z najdłuższego zakresu panelu", async () => {
    const now = new Date("2026-12-17T12:00:00Z");
    await purgeOldPageVisits(now);
    const cutoff = Date.parse(calls[0].filters[0][1] as string);
    const maxDays = Math.max(...STATS_RANGES.map((r) => r.days));
    expect(cutoff).toBeLessThan(now.getTime() - (maxDays + 1) * 86_400_000);
  });

  it.each(["42P01", "PGRST205"])("brak tabeli (%s): ostrzeżenie z kodem, bez wyjątku", async (code) => {
    result.error = { code };
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    await expect(purgeOldPageVisits()).resolves.toBeUndefined();
    expect(warn.mock.calls[0][0]).toBe(`[visits] purge skipped: table missing (${code})`);
    warn.mockRestore();
  });

  it("inny błąd albo wyjątek: log z kodem, bez wyjątku (cron działa dalej)", async () => {
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    result.error = { code: "57014" };
    await expect(purgeOldPageVisits()).resolves.toBeUndefined();
    result.error = {};
    await expect(purgeOldPageVisits()).resolves.toBeUndefined();
    result.error = null;
    result.throws = true;
    await expect(purgeOldPageVisits()).resolves.toBeUndefined();
    expect(err.mock.calls.map((c) => c.join(" "))).toEqual([
      "[visits] purge failed (57014)",
      "[visits] purge failed (unknown)",
      "[visits] purge failed: Error",
    ]);
    err.mockRestore();
  });
});
