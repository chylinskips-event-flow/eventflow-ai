import { beforeEach, describe, expect, it, vi } from "vitest";

// Przypomnienie „kontakty czekają na Twoją wiadomość”: jedno zapytanie (OR po obu stronach kontaktu)
// zamiast dwóch; błąd odczytu = 0 (kafelek się nie pokazuje), id tylko w formacie UUID.

type Query = { table: string; filters: unknown[][]; opts?: unknown };
const db = { queries: [] as Query[], result: { count: 0 as number | null, error: null as unknown } };

vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    from: (table: string) => {
      const q: Query = { table, filters: [] };
      const b: Record<string, unknown> = {
        select: (_c: unknown, opts: unknown) => ((q.opts = opts), b),
        then: (res: (v: unknown) => unknown) => {
          db.queries.push(q);
          return Promise.resolve({ data: null, ...db.result }).then(res);
        },
      };
      for (const m of ["eq", "is", "or"]) b[m] = (...args: unknown[]) => (q.filters.push([m, ...args]), b);
      return b;
    },
  }),
}));

const { countContactsToFollowUp } = await import("@/lib/contact-requests");

const ATT = "66666666-6666-4666-8666-666666666666";

beforeEach(() => {
  db.queries = [];
  db.result = { count: 0, error: null };
});

describe("countContactsToFollowUp", () => {
  it("jedno zapytanie: zaakceptowane kontakty wydarzenia bez własnego znacznika, po obu stronach", async () => {
    db.result = { count: 3, error: null };
    expect(await countContactsToFollowUp("ev-1", ATT)).toBe(3);
    expect(db.queries).toHaveLength(1);
    const [q] = db.queries;
    expect(q.table).toBe("contact_requests");
    expect(q.opts).toEqual({ count: "exact", head: true });
    expect(q.filters).toContainEqual(["eq", "event_id", "ev-1"]);
    expect(q.filters).toContainEqual(["eq", "status", "accepted"]);
    expect(q.filters).toContainEqual([
      "or",
      `and(requester_id.eq.${ATT},requester_followed_up_at.is.null),` +
        `and(recipient_id.eq.${ATT},recipient_followed_up_at.is.null)`,
    ]);
  });

  it("błąd odczytu → 0 (przypomnienie się nie pokazuje)", async () => {
    db.result = { count: null, error: { code: "57014" } };
    expect(await countContactsToFollowUp("ev-1", ATT)).toBe(0);
  });

  it("id spoza formatu UUID nie trafia do filtra", async () => {
    expect(await countContactsToFollowUp("ev-1", "x),id.not.is.null")).toBe(0);
    expect(db.queries).toHaveLength(0);
  });
});
