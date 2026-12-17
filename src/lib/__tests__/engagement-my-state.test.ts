import { beforeEach, describe, expect, it, vi } from "vitest";

// „Moje” dane uczestnika na stronie sesji (głosy, odpowiedź w ankiecie, ocena) jednym wywołaniem
// participant_session_state, z dawnymi osobnymi odczytami, gdy funkcji jeszcze nie ma w bazie.
// Render strony bierze część wspólną z cache sali, a świeżo czyta ją tylko po błędzie cache.

type Res = { data: unknown; error: null | { code: string } };
const db = {
  rpc: { data: null, error: null } as Res,
  tables: {} as Record<string, Res>,
  rpcCalls: [] as { fn: string; args: Record<string, unknown> }[],
  fromCalls: [] as string[],
};

function builder(table: string) {
  const result = () => db.tables[table] ?? { data: null, error: null };
  const b: Record<string, unknown> = {
    select: () => b,
    eq: () => b,
    neq: () => b,
    order: () => b,
    limit: () => b,
    maybeSingle: async () => result(),
    then: (res: (v: Res) => unknown, rej?: (e: unknown) => unknown) => Promise.resolve(result()).then(res, rej),
  };
  return b;
}

vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    rpc: async (fn: string, args: Record<string, unknown>) => {
      db.rpcCalls.push({ fn, args });
      return fn === "participant_session_state" ? db.rpc : { data: [], error: null };
    },
    from: (table: string) => {
      db.fromCalls.push(table);
      return builder(table);
    },
  }),
}));

const { readMySessionState, getParticipantEngagement, resetMySessionStateRpcMemo } = await import("@/lib/engagement");
const { isTransientDbError } = await import("@/lib/db-errors");

const SID = "s1";
const ME = "att1";
const shared = {
  asOf: "2026-12-17T10:00:00.000Z",
  questions: [
    { id: "q1", attendee_id: ME, content: "Moje", status: "pending" as const, vote_count: 0, created_at: "2026-12-17T09:00:00.000Z", author: null, target: null },
    { id: "q2", attendee_id: "att2", content: "Cudze", status: "pending" as const, vote_count: 3, created_at: "2026-12-17T09:01:00.000Z", author: "Ola K.", target: null },
  ],
  poll: { id: "p1", question: "?", status: "open" as const, results: [], total: 0, created_at: "2026-12-17T09:00:00.000Z" },
  hiddenByAuthor: {},
};

beforeEach(() => {
  db.rpc = { data: null, error: null };
  db.tables = {};
  db.rpcCalls = [];
  db.fromCalls = [];
  resetMySessionStateRpcMemo();
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("readMySessionState", () => {
  it("jedno wywołanie participant_session_state z uczestnikiem, sesją i ankietą; bez innych zapytań", async () => {
    db.rpc = {
      data: { voted_question_ids: ["q2"], poll_option_id: "b", feedback: { rating: 4, comment: null } },
      error: null,
    };
    expect(await readMySessionState(SID, ME, "p1")).toEqual({
      votedQuestionIds: ["q2"],
      myOptionId: "b",
      myFeedback: { rating: 4, comment: null },
    });
    expect(db.rpcCalls).toEqual([
      { fn: "participant_session_state", args: { p_session_id: SID, p_attendee_id: ME, p_poll_id: "p1" } },
    ]);
    expect(db.fromCalls).toEqual([]);
  });

  it("bez ankiety: p_poll_id null; puste wartości z bazy jako „brak”", async () => {
    db.rpc = { data: { voted_question_ids: [], poll_option_id: null, feedback: null }, error: null };
    expect(await readMySessionState(SID, ME, null)).toEqual({ votedQuestionIds: [], myOptionId: null, myFeedback: null });
    expect(db.rpcCalls[0].args.p_poll_id).toBeNull();
  });

  it("błąd bazy: TransientDbError, a nie pusta lista głosów; bez dawnych odczytów", async () => {
    db.rpc = { data: null, error: { code: "57014" } };
    const err = await readMySessionState(SID, ME, "p1").catch((e) => e);
    expect(isTransientDbError(err)).toBe(true);
    expect(db.fromCalls).toEqual([]);
  });

  it("brak funkcji w bazie (PGRST202 / 42883): dawne osobne odczyty; przez chwilę bez ponownego pytania o funkcję", async () => {
    for (const code of ["PGRST202", "42883"]) {
      resetMySessionStateRpcMemo();
      db.rpcCalls = [];
      db.fromCalls = [];
      db.rpc = { data: null, error: { code } };
      db.tables = {
        question_votes: { data: [{ question_id: "q2" }], error: null },
        poll_answers: { data: { selected_option_id: "a" }, error: null },
        feedback: { data: { rating: 5, comment: "Super" }, error: null },
      };
      expect(await readMySessionState(SID, ME, "p1")).toEqual({
        votedQuestionIds: ["q2"],
        myOptionId: "a",
        myFeedback: { rating: 5, comment: "Super" },
      });
      expect(db.fromCalls.sort()).toEqual(["feedback", "poll_answers", "question_votes"]);
      // Kolejne odczyty od razu dawną drogą (bez nieudanego wywołania funkcji za każdym razem).
      await readMySessionState(SID, ME, "p1");
      expect(db.rpcCalls).toHaveLength(1);
    }
  });

  it("dawna droga: bez ankiety i bez oceny (…/state) — tylko głosy", async () => {
    db.rpc = { data: null, error: { code: "PGRST202" } };
    db.tables = { question_votes: { data: [], error: null } };
    await readMySessionState(SID, ME, null, { withFeedback: false });
    expect(db.fromCalls).toEqual(["question_votes"]);
  });

  it("dawna droga: błąd któregokolwiek odczytu to TransientDbError", async () => {
    db.rpc = { data: null, error: { code: "PGRST202" } };
    for (const table of ["question_votes", "poll_answers", "feedback"]) {
      db.tables = { [table]: { data: null, error: { code: "57014" } } };
      expect(isTransientDbError(await readMySessionState(SID, ME, "p1").catch((e) => e))).toBe(true);
    }
  });
});

describe("getParticipantEngagement (render strony sesji)", () => {
  it("część wspólna z cache sali: bez ponownego odczytu pytań i ankiety; ankieta z cache do „moich” danych", async () => {
    db.rpc = { data: { voted_question_ids: ["q2"], poll_option_id: "b", feedback: { rating: 3, comment: "Ok" } }, error: null };
    const e = await getParticipantEngagement(SID, ME, shared);
    expect(db.fromCalls).toEqual([]);
    expect(db.rpcCalls).toEqual([
      { fn: "participant_session_state", args: { p_session_id: SID, p_attendee_id: ME, p_poll_id: "p1" } },
    ]);
    expect(e.asOf).toBe(shared.asOf);
    expect(e.questions.find((q) => q.id === "q2")).toMatchObject({ has_voted: true, is_mine: false });
    expect(e.questions.find((q) => q.id === "q1")).toMatchObject({ has_voted: false, is_mine: true });
    expect(e.poll).toMatchObject({ id: "p1", myOptionId: "b" });
    expect(e.myFeedback).toEqual({ rating: 3, comment: "Ok" });
    expect(e.myQuestionCount).toBe(1);
  });

  it("bez cache (błąd cache sali): świeży odczyt części wspólnej", async () => {
    db.tables = { questions: { data: [], error: null }, polls: { data: null, error: null } };
    db.rpc = { data: { voted_question_ids: [], poll_option_id: null, feedback: null }, error: null };
    const e = await getParticipantEngagement(SID, ME, null);
    expect(db.fromCalls).toContain("questions");
    expect(db.fromCalls).toContain("polls");
    expect(e.questions).toEqual([]);
    expect(e.poll).toBeNull();
    expect(db.rpcCalls.find((c) => c.fn === "participant_session_state")?.args.p_poll_id).toBeNull();
  });

  it("błąd „moich” danych nie wywraca strony (jak dawniej): widok bez nich, odświeżanie je uzupełni", async () => {
    db.rpc = { data: null, error: { code: "57014" } };
    const e = await getParticipantEngagement(SID, ME, shared);
    expect(e.questions.every((q) => !q.has_voted)).toBe(true);
    expect(e.poll?.myOptionId).toBeNull();
    expect(e.myFeedback).toBeNull();
  });

  it("błąd świeżego odczytu części wspólnej nadal rzuca (pusta lista wyglądałaby jak „brak pytań”)", async () => {
    db.tables = { questions: { data: null, error: { code: "57014" } } };
    await expect(getParticipantEngagement(SID, ME, null)).rejects.toThrow();
  });
});
