import { beforeEach, describe, expect, it, vi } from "vitest";

const calls: { table: string; filters: [string, string, unknown][] }[] = [];
let result: { data: { id: string }[] | null; error: { message: string } | null } = { data: [], error: null };

vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    from: (table: string) => {
      const entry = { table, filters: [] as [string, string, unknown][] };
      calls.push(entry);
      const q = {
        delete: () => q,
        eq: (c: string, v: unknown) => (entry.filters.push(["eq", c, v]), q),
        lt: (c: string, v: unknown) => (entry.filters.push(["lt", c, v]), q),
        select: async () => result,
      };
      return q;
    },
  }),
}));

const { purgeClosedInquiries } = await import("@/lib/sales-inquiry-retention");

beforeEach(() => {
  calls.length = 0;
  result = { data: [], error: null };
  vi.spyOn(console, "log").mockImplementation(() => {});
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("purgeClosedInquiries", () => {
  it("usuwa tylko zamknięte przed granicą 12 miesięcy i zwraca liczbę", async () => {
    result = { data: [{ id: "a" }, { id: "b" }], error: null };
    expect(await purgeClosedInquiries(new Date("2027-12-03T03:00:00Z"))).toBe(2);
    expect(calls).toEqual([
      {
        table: "sales_inquiries",
        filters: [
          ["eq", "status", "closed"],
          ["lt", "handled_at", "2026-12-03T03:00:00.000Z"],
        ],
      },
    ]);
  });

  it("błąd bazy → null, bez wyjątku", async () => {
    result = { data: null, error: { message: "relation does not exist" } };
    expect(await purgeClosedInquiries()).toBeNull();
  });
});
