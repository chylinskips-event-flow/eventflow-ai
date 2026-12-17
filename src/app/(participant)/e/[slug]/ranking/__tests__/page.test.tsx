import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ReactElement, ReactNode } from "react";
import { createPgFake, fakeId, type FakeRow } from "@/lib/__tests__/helpers/pg-fake";

// Ranking: Top 10 widocznych z miejscem globalnym i własne miejsce liczone zliczeniami (count head)
// wśród wszystkich zatwierdzonych — także daleko poza pierwszymi 1000 wierszy.

const db = createPgFake();
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => db.client }));
vi.mock("next/headers", () => ({ headers: async () => new Headers() }));
vi.mock("next/navigation", () => ({
  redirect: (to: string) => {
    throw new Error(`redirect ${to}`);
  },
}));
vi.mock("@/lib/request-origin", () => ({ getOrigin: () => "https://eventro.test" }));
vi.mock("@/lib/event-url", () => ({ buildEventInternalPath: (slug: string, path: string) => `/e/${slug}${path}` }));
const me = { current: null as null | FakeRow };
vi.mock("@/lib/attendee-session", () => ({ getCurrentAttendee: async () => me.current }));
vi.mock("@/lib/events", () => ({
  getEventBySlugForRegistration: async () => ({
    id: "e-1",
    name: "Ev",
    banner_url: null,
    gamification_enabled: true,
    lottery_points_per_ticket: null,
  }),
}));
vi.mock("@/components/participant/section-hero", () => ({
  SectionHero: () => null,
  SectionHeroAction: () => null,
  SectionHeroMedia: () => null,
}));

const { default: RankingPage } = await import("../page");

/** Wartości propsa `rank` wszystkich odznak w drzewie elementów (bez renderowania). */
function ranks(node: ReactNode, out: number[] = []): number[] {
  if (!node || typeof node !== "object") return out;
  if (Array.isArray(node)) {
    node.forEach((n) => ranks(n, out));
    return out;
  }
  const props = (node as ReactElement<Record<string, unknown>>).props ?? {};
  if (typeof props.rank === "number") out.push(props.rank);
  ranks(props.children as ReactNode, out);
  return out;
}

const t0 = Date.UTC(2026, 11, 1, 8);
const person = (n: number, points: number, over: FakeRow = {}): FakeRow => ({
  id: fakeId("a", n),
  event_id: "e-1",
  status: "approved",
  networking_visible: true,
  first_name: "Jan",
  last_name: `N${n}`,
  company: null,
  avatar_url: null,
  points,
  created_at: new Date(t0 + n * 1000).toISOString(),
  ...over,
});

beforeEach(() => {
  db.reset();
});

describe("ranking", () => {
  it("3000 osób: moje miejsce poza pierwszymi 1000, Top 10 z miejscem globalnym (ukryci też się liczą)", async () => {
    // Punkty malejąco z n; ukryci: a-000002 (3. miejsce globalnie) i a-000005.
    db.tables.attendees = Array.from({ length: 3000 }, (_, n) =>
      person(n, 10_000 - n, n === 2 || n === 5 ? { networking_visible: false } : {}),
    );
    // Remis z poprzednikiem: ten sam wynik, później zarejestrowany → za nim.
    db.tables.attendees[2501].points = db.tables.attendees[2500].points;
    db.tables.attendees.push(person(5000, 99_999, { status: "pending" })); // poza rankingiem
    me.current = db.tables.attendees[2501];

    const page = await RankingPage({ params: Promise.resolve({ slug: "ev" }) });
    const all = ranks(page);
    // Top 10 widocznych: miejsca 1,2,4,5,7..12 (3 i 6 zajmują ukryci), potem moje miejsce.
    expect(all.slice(0, 10)).toEqual([1, 2, 4, 5, 7, 8, 9, 10, 11, 12]);
    expect(all[10]).toBe(2502);
    // Bez czytania całej listy: Top 10, ukryci przed dziesiątym (ograniczony odczyt) i zliczenia.
    const reads = db.calls.filter((c) => c.table === "attendees" && !c.head);
    expect(reads.map((c) => c.limit)).toEqual([10, 500]);
  });

  it("bez ukrytych przed dziesiątym: miejsca 1..10 jednym sprawdzeniem", async () => {
    db.tables.attendees = Array.from({ length: 1500 }, (_, n) => person(n, 5_000 - n));
    me.current = db.tables.attendees[1400];
    const page = await RankingPage({ params: Promise.resolve({ slug: "ev" }) });
    expect(ranks(page)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 1401]);
    // 3 zliczenia na moje miejsce; ukrytych sprawdza jeden odczyt wierszy.
    expect(db.calls.filter((c) => c.head)).toHaveLength(3);
  });

  it("remis punktów i chwili rejestracji (import gości): Top 10 i moje miejsce spójne", async () => {
    const same = new Date(t0).toISOString();
    db.tables.attendees = Array.from({ length: 12 }, (_, n) => person(n, 100, { created_at: same }));
    me.current = db.tables.attendees[1];
    const page = await RankingPage({ params: Promise.resolve({ slug: "ev" }) });
    const all = ranks(page);
    expect(all.slice(0, 10)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
    // Moje miejsce = miejsce mojego wiersza w Top 10 (ten sam porządek: punkty, rejestracja, id).
    const myIndex = db.tables.attendees.map((a) => a.id).sort().indexOf(me.current!.id as string);
    expect(all[10] ?? myIndex + 1).toBe(myIndex + 1);
  });
});
