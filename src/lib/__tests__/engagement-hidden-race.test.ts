import { beforeEach, describe, expect, it, vi } from "vitest";
import { createPgFake, fakeId, type FakeRow } from "@/lib/__tests__/helpers/pg-fake";

// Limit „moich” pytań uczestnika: pytanie ukryte przez moderację MIĘDZY równoległymi odczytami
// (widoczne → ukryte) nie może liczyć się dwa razy.

const db = createPgFake();
/** Wywoływane tuż przed wykonaniem odczytu ukrytych pytań (symulacja zmiany statusu w trakcie). */
let beforeHiddenRead: (() => void) | null = null;

const client = {
  ...db.client,
  from(table: string) {
    const b = db.client.from(table) as Record<string, unknown>;
    if (table !== "questions") return b;
    let hiddenQuery = false;
    const eq = b.eq as (c: string, v: unknown) => unknown;
    const then = b.then as (res: (v: unknown) => unknown, rej?: (e: unknown) => unknown) => Promise<unknown>;
    b.eq = (c: string, v: unknown) => {
      if (c === "status" && v === "hidden") hiddenQuery = true;
      eq(c, v);
      return b;
    };
    b.then = (res: (v: unknown) => unknown, rej?: (e: unknown) => unknown) => {
      if (hiddenQuery && beforeHiddenRead) beforeHiddenRead();
      return then(res, rej);
    };
    return b;
  },
};
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => client }));

const { readSessionSharedState, buildParticipantEngagement } = await import("@/lib/engagement");

const SESSION = "s-1";
const ME = fakeId("a", 1);

function question(n: number, over: FakeRow = {}): FakeRow {
  return {
    id: fakeId("q", n),
    session_id: SESSION,
    attendee_id: ME,
    content: `Pytanie ${n}`,
    status: "pending",
    vote_count: 0,
    is_anonymous: false,
    created_at: new Date(Date.UTC(2026, 11, 1, 8, n)).toISOString(),
    target_speaker_id: null,
    attendees: { first_name: "Ala", last_name: "Nowak", company: null },
    target_speaker: null,
    ...over,
  };
}

beforeEach(() => {
  db.reset();
  beforeHiddenRead = null;
  db.tables.polls = [];
  db.tables.questions = [question(1), question(2), question(3, { status: "hidden" })];
});

const myCount = (state: Awaited<ReturnType<typeof readSessionSharedState>>) =>
  buildParticipantEngagement(state, { votedQuestionIds: [], myOptionId: null, myFeedback: null }, ME).myQuestionCount;

describe("myQuestionCount przy zmianie statusu w trakcie odczytu", () => {
  it("bez zmian: widoczne + ukryte", async () => {
    const state = await readSessionSharedState(SESSION, "2026-12-01T10:00:00Z");
    expect(state.hiddenByAuthor[ME]).toBe(1);
    expect(myCount(state)).toBe(3);
  });

  it("pytanie ukryte między odczytami (jest w obu) liczy się raz", async () => {
    beforeHiddenRead = () => {
      // Nowy obiekt: lista widoczna ma już swoją kopię wiersza (jak z bazy).
      db.tables.questions[0] = { ...db.tables.questions[0], status: "hidden" };
    };
    const state = await readSessionSharedState(SESSION, "2026-12-01T10:00:00Z");
    // Lista widoczna złapała q1 jeszcze jako oczekujące, odczyt ukrytych — już jako ukryte.
    expect(state.questions.some((q) => q.id === fakeId("q", 1))).toBe(true);
    expect(state.hiddenByAuthor[ME]).toBe(1);
    expect(myCount(state)).toBe(3);
  });
});
