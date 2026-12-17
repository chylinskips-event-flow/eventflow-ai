import { describe, expect, it, vi } from "vitest";

// Linki obsługi posiłku i dodatkowego wejścia: weryfikacja tokenu w React cache(), tak jak
// recepcja — strona i akcja w jednym żądaniu nie odpytują bazy ponownie o ten sam token.
// Poza RSC React.cache nie zapamiętuje, więc atrapa cache() zapamiętuje wynik po argumencie.

vi.mock("react", async (orig) => ({
  ...(await orig<typeof import("react")>()),
  cache: <A, R>(fn: (arg: A) => R) => {
    const memo = new Map<A, R>();
    return (arg: A) => {
      if (!memo.has(arg)) memo.set(arg, fn(arg));
      return memo.get(arg)!;
    };
  },
}));

type Row = Record<string, unknown>;
const tables: Record<string, Row[]> = {
  events: [{ id: "event-a", organization_id: "org-a", slug: "konf", name: "Konf", deleted_at: null }],
  event_meals: [{ id: "meal-1", event_id: "event-a", name: "Lunch", access_token: "meal-tok" }],
  event_access_levels: [{ id: "lvl-1", event_id: "event-a", name: "VIP", access_token: "lvl-tok" }],
  event_suspensions: [],
  organization_suspensions: [],
};
const queried: string[] = [];

function builder(table: string) {
  queried.push(table);
  const filters: [string, unknown][] = [];
  const b: Record<string, unknown> = {
    select: () => b,
    eq: (c: string, v: unknown) => (filters.push([c, v]), b),
    maybeSingle: async () => ({
      data: (tables[table] ?? []).find((r) => filters.every(([c, v]) => r[c] === v)) ?? null,
      error: null,
    }),
  };
  return b;
}

vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => ({ from: (t: string) => builder(t) }) }));

const { getMealByToken } = await import("@/lib/meals");
const { getAccessLevelByToken } = await import("@/lib/access-levels");

describe("weryfikacja linku obsługi w cache()", () => {
  it("posiłek: drugie wywołanie z tym samym tokenem nie pyta bazy", async () => {
    queried.length = 0;
    const first = await getMealByToken("meal-tok");
    const count = queried.length;
    expect(first?.meal.id).toBe("meal-1");
    expect(await getMealByToken("meal-tok")).toBe(first);
    expect(queried.length).toBe(count);
  });

  it("dodatkowe wejście: drugie wywołanie z tym samym tokenem nie pyta bazy", async () => {
    queried.length = 0;
    const first = await getAccessLevelByToken("lvl-tok");
    const count = queried.length;
    expect(first?.level.id).toBe("lvl-1");
    expect(await getAccessLevelByToken("lvl-tok")).toBe(first);
    expect(queried.length).toBe(count);
  });

  it("inny token to osobna weryfikacja", async () => {
    queried.length = 0;
    expect(await getMealByToken("inny")).toBeNull();
    expect(queried).toContain("event_meals");
  });
});
