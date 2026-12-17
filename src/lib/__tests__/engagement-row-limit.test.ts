import { beforeEach, describe, expect, it, vi } from "vitest";
import { createPgFake, fakeId, type FakeRow } from "@/lib/__tests__/helpers/pg-fake";
import { isTransientDbError } from "@/lib/db-errors";

// Limit 1000 wierszy PostgREST w Q&A i ocenach: najnowsze pytania nie znikają, omawiane i najpopularniejsze
// zostają zawsze, liczniki i średnia ocen liczą się z kompletu.

const db = createPgFake();
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => db.client }));

const { readSessionSharedState, getModeratorSessionEngagement, getOrganizerEngagement, getQaProjectorState } =
  await import("@/lib/engagement");

const SESSION = "s-1";
const minute = (n: number) => new Date(Date.UTC(2026, 11, 1, 8, 0, 0) + n * 60_000).toISOString();

function question(n: number, over: FakeRow = {}): FakeRow {
  return {
    id: fakeId("q", n),
    session_id: SESSION,
    attendee_id: fakeId("a", n % 50),
    content: `Pytanie ${n}`,
    status: "pending",
    vote_count: 0,
    is_anonymous: false,
    created_at: minute(n),
    target_speaker_id: null,
    attendees: { first_name: "Ala", last_name: "Nowak", company: null },
    target_speaker: null,
    ...over,
  };
}

/** 1500 pytań: najstarsze omawiane, drugie najstarsze z największą liczbą głosów, kilka ukrytych i odpowiedzianych. */
function seedQuestions() {
  db.tables.questions = Array.from({ length: 1500 }, (_, n) => {
    if (n === 0) return question(n, { status: "selected" });
    if (n === 1) return question(n, { vote_count: 99 });
    if (n >= 10 && n < 20) return question(n, { status: "hidden" });
    if (n >= 20 && n < 50) return question(n, { status: "answered" });
    return question(n);
  });
  db.tables.polls = [];
}

beforeEach(() => {
  db.reset();
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("pytania sesji powyżej 1000", () => {
  it("uczestnik (wspólny cache): najnowsze 1000 + stare omawiane i najpopularniejsze", async () => {
    seedQuestions();
    const state = await readSessionSharedState(SESSION, "2026-12-01T10:00:00Z");
    const ids = new Set(state.questions.map((q) => q.id));
    expect(ids.has(fakeId("q", 1499))).toBe(true); // najnowsze nie odpada
    expect(ids.has(fakeId("q", 500))).toBe(true);
    expect(ids.has(fakeId("q", 0))).toBe(true); // omawiane mimo wieku
    expect(ids.has(fakeId("q", 1))).toBe(true); // najwięcej głosów mimo wieku
    expect(state.questions.length).toBeGreaterThan(1000);
    expect(new Set(state.questions.map((q) => q.id)).size).toBe(state.questions.length); // bez dubli
  });

  it("uczestnik (wspólny cache): bez ukrytych na liście i w limicie, tylko ich liczba na autora", async () => {
    seedQuestions();
    // Ukryte wśród najnowszych: nie mogą wypychać widocznych z limitu 1000.
    for (let n = 1490; n < 1500; n++) db.tables.questions[n].status = "hidden";
    const state = await readSessionSharedState(SESSION, "2026-12-01T10:00:00Z");
    expect(state.questions.some((q) => q.status === "hidden")).toBe(false);
    // 1000 najnowszych WIDOCZNYCH to q490–q1489 (gdyby ukryte liczyły się do limitu, q490 by odpadło).
    expect(state.questions.some((q) => q.id === fakeId("q", 490))).toBe(true);
    expect(state.questions.some((q) => q.id === fakeId("q", 489))).toBe(false);
    // 20 ukrytych (n 10–19 i 1490–1499); autor = a(n % 50)
    expect(Object.values(state.hiddenByAuthor).reduce((s, c) => s + c, 0)).toBe(20);
    expect(state.hiddenByAuthor[fakeId("a", 10)]).toBe(1);
    expect(state.hiddenByAuthor[fakeId("a", 40)]).toBe(1);
    expect(state.hiddenByAuthor[fakeId("a", 30)]).toBeUndefined();
  });

  it("uczestnik: błąd odczytu pytań rzuca TransientDbError (nie pusta lista w cache)", async () => {
    seedQuestions();
    db.errors.questions = { code: "57014" };
    const err = await readSessionSharedState(SESSION).catch((e) => e);
    expect(isTransientDbError(err)).toBe(true);
  });

  it("prowadzący: liczniki z kompletu (count head), lista z najnowszymi i omawianym", async () => {
    seedQuestions();
    db.tables.questions[1495].status = "hidden"; // ukryte wśród najnowszych
    const m = await getModeratorSessionEngagement(SESSION);
    expect(m.questionCounts).toEqual({ total: 1500, pending: 1458, selected: 1, answered: 30, hidden: 11 });
    expect(m.questions[0].id).toBe(fakeId("q", 0)); // sortQuestions: omawiane pierwsze
    expect(m.questions.some((q) => q.id === fakeId("q", 1499))).toBe(true);
    // Prowadzący nadal widzi ukryte (tylko widok uczestnika je pomija).
    expect(m.questions.some((q) => q.status === "hidden")).toBe(true);
  });

  it("organizator: liczniki z kompletu, a średnia ocen ze wszystkich 2500 ocen (nie z najnowszych 1000)", async () => {
    seedQuestions();
    db.tables.questions[1495].status = "hidden"; // ukryte wśród najnowszych
    // 1500 starszych piątek, 1000 nowszych jedynek: z najnowszych 1000 średnia wyszłaby 1.0.
    db.tables.feedback = Array.from({ length: 2500 }, (_, n) => ({
      id: fakeId("f", n),
      session_id: SESSION,
      rating: n < 1500 ? 5 : 1,
      comment: n % 2 === 0 ? `Komentarz ${n}` : null,
      created_at: minute(n),
      attendees: { first_name: "Jan", last_name: "Kowalski", company: null },
    }));
    const o = await getOrganizerEngagement(SESSION);
    expect(o.rating.count).toBe(2500);
    expect(o.rating.distribution).toEqual([1000, 0, 0, 0, 1500]);
    expect(o.rating.average).toBe(3.4);
    expect(o.questionCounts.total).toBe(1500);
    expect(o.questions.some((q) => q.status === "hidden")).toBe(true); // organizator widzi ukryte
    // Lista komentarzy: tylko z treścią, najnowsze, ograniczona.
    expect(o.feedback.length).toBe(1000);
    expect(o.feedback.every((f) => f.comment)).toBe(true);
    expect(o.feedback[0].comment).toBe("Komentarz 2498");
  });
});

describe("rzutnik Q&A", () => {
  const TOKEN = "11111111-1111-4111-8111-111111111111";
  beforeEach(() => {
    db.tables.sessions = [
      {
        id: SESSION,
        title: "Sesja",
        room: null,
        event_id: "e-1",
        qa_present_token: TOKEN,
        events: { id: "e-1", name: "Ev", slug: "ev", status: "live", primary_color: null, organization_id: "o-1", deleted_at: null },
      },
    ];
    db.tables.event_suspensions = [];
    db.tables.organization_suspensions = [];
  });

  it("omawiane + 8 najpopularniejszych oczekujących, nawet gdy pytań jest ponad 1000", async () => {
    seedQuestions();
    // Najpopularniejsze rozrzucone po całej sesji (część poza dowolnym wycinkiem 1000).
    for (const n of [1, 700, 1200, 1300, 1400, 1450, 1460, 1470, 1480, 1490]) {
      const q = db.tables.questions.find((r) => r.id === fakeId("q", n))!;
      q.vote_count = n === 1 ? 99 : 10 + (n % 50);
    }
    const state = await getQaProjectorState(TOKEN);
    expect(state?.selected?.id).toBe(fakeId("q", 0));
    expect(state?.questions).toHaveLength(8);
    expect(state?.questions[0].id).toBe(fakeId("q", 1)); // 99 głosów, najstarsze pytanie
    expect(state?.questions.map((q) => q.vote_count)).toEqual([...state!.questions.map((q) => q.vote_count)].sort((a, b) => b - a));
    // Rzutnik czyta tylko tyle, ile pokazuje.
    const reads = db.calls.filter((c) => c.table === "questions");
    expect(reads.map((c) => c.limit).sort()).toEqual([1, 8]);
  });
});
