import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ReactElement, ReactNode } from "react";
import { createPgFake, fakeId, type FakeRow } from "@/lib/__tests__/helpers/pg-fake";
import { isTransientDbError } from "@/lib/db-errors";

// Katalog uczestników: komplet ponad limit 1000 wierszy PostgREST, polska kolejność alfabetyczna,
// pytający zawsze pierwszy (także gdy jest ukryty w networkingu).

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
const me = { id: "", matches_generated_at: null as string | null, interests: [], industry: null };
vi.mock("@/lib/attendee-session", () => ({ getCurrentAttendee: async () => me }));
vi.mock("@/lib/events", () => ({
  getEventBySlugForRegistration: async () => ({ id: "e-1", name: "Ev", banner_url: null, gamification_enabled: true }),
}));
vi.mock("@/lib/matchmaking", () => ({ getCachedMatches: async () => [] }));
vi.mock("@/lib/contact-requests", () => ({ getContactStatesForEvent: async () => ({}) }));
vi.mock("@/components/participant/section-hero", () => ({
  SectionHero: () => null,
  SectionHeroAction: () => null,
  SectionHeroMedia: () => null,
}));
vi.mock("../attendee-list", () => ({ AttendeeList: () => null }));
vi.mock("../recommended-contacts", () => ({ RecommendedContacts: () => null }));

const { default: AttendeesPage } = await import("../page");

/** Szuka w drzewie elementów (bez renderowania) propsów elementu z polem `attendees`. */
function findProp<T>(node: ReactNode, key: string): T | undefined {
  if (!node || typeof node !== "object") return undefined;
  if (Array.isArray(node)) {
    for (const n of node) {
      const hit = findProp<T>(n, key);
      if (hit !== undefined) return hit;
    }
    return undefined;
  }
  const props = (node as ReactElement<Record<string, unknown>>).props ?? {};
  if (key in props) return props[key] as T;
  return findProp<T>(props.children as ReactNode, key);
}

const person = (n: number, over: FakeRow = {}): FakeRow => ({
  id: fakeId("a", n),
  event_id: "e-1",
  status: "approved",
  networking_visible: true,
  first_name: "Jan",
  last_name: `Nazwisko${String(n).padStart(5, "0")}`,
  company: null,
  job_title: null,
  industry: null,
  interests: [],
  looking_for: null,
  avatar_url: null,
  points: 0,
  ...over,
});

beforeEach(() => {
  db.reset();
});

describe("katalog uczestników", () => {
  it("2500 osób: komplet, po polsku alfabetycznie, ja pierwszy mimo ukrycia", async () => {
    db.tables.attendees = Array.from({ length: 2500 }, (_, n) => person(n));
    db.tables.attendees.push(person(9001, { last_name: "Łukasiewicz" }));
    db.tables.attendees.push(person(9002, { last_name: "Lis" }));
    db.tables.attendees.push(person(9003, { last_name: "Mazur" }));
    // Ja: ukryty w networkingu, id na samym końcu (poza pierwszą stroną).
    db.tables.attendees.push(person(9999, { last_name: "Zając", networking_visible: false }));
    // Niewidoczni dla mnie: ukryty ktoś inny i oczekujący.
    db.tables.attendees.push(person(9998, { networking_visible: false }));
    db.tables.attendees.push(person(9997, { status: "pending" }));
    me.id = fakeId("a", 9999);

    const page = await AttendeesPage({ params: Promise.resolve({ slug: "ev" }) });
    const list = findProp<{ id: string; last_name: string }[]>(page, "attendees")!;
    expect(list).toHaveLength(2504);
    expect(list[0].id).toBe(me.id);
    const names = list.slice(1).map((a) => a.last_name);
    expect(names.indexOf("Lis")).toBeLessThan(names.indexOf("Łukasiewicz"));
    expect(names.indexOf("Łukasiewicz")).toBeLessThan(names.indexOf("Mazur"));
    expect(names).not.toContain("Zając");
  });

  it("błąd bazy → wyjątek (ekran „spróbuj ponownie”), nie pusty katalog", async () => {
    db.tables.attendees = [person(1)];
    db.errors.attendees = { code: "57014" };
    me.id = fakeId("a", 1);
    const err = await AttendeesPage({ params: Promise.resolve({ slug: "ev" }) }).catch((e) => e);
    expect(isTransientDbError(err)).toBe(true);
  });
});
