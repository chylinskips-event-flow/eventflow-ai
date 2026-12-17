import { describe, it, expect, vi, beforeEach } from "vitest";

const S1 = "11111111-1111-4111-8111-111111111111";
const Q1 = "22222222-2222-4222-8222-222222222222";
const P1 = "33333333-3333-4333-8333-333333333333";

const revalidatePath = vi.fn();
vi.mock("next/cache", () => ({ revalidatePath, unstable_cache: (fn: unknown) => fn }));
/** Zadania po odpowiedzi (after) — test uruchamia je sam, żeby sprawdzić, że nie dzieją się przed odpowiedzią. */
const afterTasks: (() => unknown)[] = [];
vi.mock("next/server", () => ({ after: (fn: () => unknown) => afterTasks.push(fn) }));
const invalidateSessionLive = vi.fn();

const ctx = {
  attendee: null as null | { id: string; event_id: string; first_name?: string; last_name?: string; company?: string | null },
  event: { id: "ev1", organization_id: "org1", status: "live" } as { id: string; organization_id: string; status: string },
  session: { id: S1, starts_at: "2020-01-01T10:00:00Z", questions_enabled: true, speakers: [] } as null | {
    id: string;
    starts_at: string | null;
    questions_enabled: boolean;
    speakers: { id: string; name: string }[];
  },
  liveQa: true,
  accessError: false,
  /** Błąd tylko odczytu wspólnego cache sali (getSessionLiveCached), świeży odczyt działa. */
  liveError: false,
  /** Wspólny dostęp z cache sali (answerPoll); undefined = jak świeży odczyt. */
  cachedAccess: undefined as undefined | null | { event: unknown; session: unknown; liveQa: boolean },
  freshReads: 0,
  /** Błąd bazy przy odczycie uczestnika z cookie (getCurrentAttendee rzuca TransientDbError);
   *  liczba = rzuca od tego wywołania (1 = od pierwszego). */
  attendeeError: false as boolean | number,
  attendeeCalls: 0,
};
vi.mock("@/lib/attendee-session", async () => {
  const { TransientDbError } = await import("@/lib/db-errors");
  return {
    getCurrentAttendee: async () => {
      ctx.attendeeCalls++;
      const failFrom = ctx.attendeeError === true ? 1 : ctx.attendeeError || Infinity;
      if (ctx.attendeeCalls >= failFrom) throw new TransientDbError("attendee", "57014");
      return ctx.attendee;
    },
  };
});
const freshAccess = () => (ctx.session ? { event: ctx.event, session: ctx.session, liveQa: ctx.liveQa } : null);
vi.mock("@/lib/engagement-live", () => ({
  invalidateSessionLive: (id: string) => invalidateSessionLive(id),
  readSessionAccess: async () => {
    ctx.freshReads++;
    if (ctx.accessError) throw new Error("db down");
    return freshAccess();
  },
  getSessionLiveCached: async () => {
    if (ctx.accessError || ctx.liveError) throw new Error("db down");
    return { asOf: "2026-12-16T10:00:00.000Z", access: ctx.cachedAccess === undefined ? freshAccess() : ctx.cachedAccess, shared: null };
  },
}));

type Op = { table: string; op: string; payload?: unknown; opts?: unknown };
const ops: Op[] = [];
const rows: Record<string, unknown> = {};
let questionCount = 0;
let insertError: null | { code: string; message: string } = null;
/** Ile wierszy zwraca zapis głosu (0 = głos już był / już go nie było). */
let changedRows = 1;
/** Wynik funkcji answer_poll w bazie. */
let rpcResult: { data: unknown; error: null | { code: string; message?: string } } = { data: "ok", error: null };
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    rpc: async (fn: string, args: unknown) => {
      ops.push({ table: fn, op: "rpc", payload: args });
      return rpcResult;
    },
    from: (table: string) => {
      const write = (op: Op, result: () => unknown) => {
        ops.push(op);
        const done = Promise.resolve(result());
        return Object.assign(done, {
          select: () => Object.assign(Promise.resolve({ data: Array.from({ length: changedRows }, () => ({})), error: null }), {
            single: async () => ({
              data: insertError ? null : { id: "q-new", status: "pending", vote_count: 0, created_at: "2026-12-15T10:00:00.000Z" },
              error: insertError,
            }),
          }),
        });
      };
      const b = {
        select: (_cols?: string, opts?: { head?: boolean }) => {
          if (opts?.head) return { eq: () => ({ eq: async () => ({ count: questionCount, error: null }) }) };
          return b;
        },
        eq: () => b,
        maybeSingle: async () => ({ data: rows[table] ?? null, error: null }),
        insert: (payload: unknown) => write({ table, op: "insert", payload }, () => ({ error: insertError })),
        upsert: (payload: unknown, opts?: unknown) => write({ table, op: "upsert", payload, opts }, () => ({ error: null })),
        delete: () => ({
          eq: () => ({ eq: () => write({ table, op: "delete" }, () => ({ error: null })) }),
        }),
      };
      return b;
    },
  }),
}));

const a = await import("../actions");
const idle = { status: "idle" as const };
const form = (v: Record<string, string>) => {
  const fd = new FormData();
  for (const [k, val] of Object.entries(v)) fd.set(k, val);
  return fd;
};

beforeEach(() => {
  ops.length = 0;
  for (const k of Object.keys(rows)) delete rows[k];
  questionCount = 0;
  insertError = null;
  changedRows = 1;
  revalidatePath.mockClear();
  afterTasks.length = 0;
  invalidateSessionLive.mockClear();
  ctx.attendee = { id: "att1", event_id: "ev1", first_name: "Anna", last_name: "Nowak", company: null };
  ctx.event = { id: "ev1", organization_id: "org1", status: "live" };
  ctx.session = { id: S1, starts_at: "2020-01-01T10:00:00Z", questions_enabled: true, speakers: [] };
  ctx.liveQa = true;
  ctx.accessError = false;
  ctx.liveError = false;
  ctx.cachedAccess = undefined;
  ctx.freshReads = 0;
  ctx.attendeeError = false;
  ctx.attendeeCalls = 0;
  rpcResult = { data: "ok", error: null };
});

describe("autoryzacja uczestnika", () => {
  it("bez cookie uczestnika → błąd, zero zapisów", async () => {
    ctx.attendee = null;
    expect(await a.askQuestion("ev", S1, idle, form({ content: "x" }))).toMatchObject({ status: "error" });
    expect(await a.setQuestionVote("ev", S1, Q1, true)).toMatchObject({ status: "error" });
    expect(await a.answerPoll("ev", S1, P1, "a")).toMatchObject({ status: "error" });
    expect(await a.rateSession("ev", S1, idle, form({ rating: "5" }))).toMatchObject({ status: "error" });
    expect(ops).toHaveLength(0);
  });

  it("uczestnik innego eventu → błąd", async () => {
    ctx.attendee = { id: "att1", event_id: "inny" };
    expect(await a.askQuestion("ev", S1, idle, form({ content: "x" }))).toMatchObject({ status: "error" });
    expect(ops).toHaveLength(0);
  });

  it("sesja spoza eventu → błąd", async () => {
    ctx.session = null;
    expect(await a.askQuestion("ev", S1, idle, form({ content: "x" }))).toMatchObject({ status: "error", message: "Sesja nie istnieje." });
  });

  it("plan bez live_qa → funkcja niedostępna", async () => {
    ctx.liveQa = false;
    expect(await a.askQuestion("ev", S1, idle, form({ content: "x" }))).toMatchObject({ status: "error" });
    expect(ops).toHaveLength(0);
  });

  it("niepoprawne identyfikatory (sesja, pytanie, ankieta): „nie istnieje” bez zapytań do bazy", async () => {

    ctx.attendee = { id: "att1", event_id: "ev1" };
    rows.questions = { id: Q1, attendee_id: "att2", status: "pending", vote_count: 0 };

    expect(await a.askQuestion("ev", "nie-uuid", idle, form({ content: "x" }))).toEqual({ status: "error", message: "Sesja nie istnieje." });
    expect(await a.setQuestionVote("ev", S1, "x", true)).toEqual({ status: "error", message: "Pytanie nie istnieje." });
    expect(await a.answerPoll("ev", S1, "x", "a")).toMatchObject({ status: "error" });
    expect(ops).toHaveLength(0);
  });

  it("błąd bazy przy sprawdzaniu sesji → „spróbuj za chwilę”, nie „sesja wygasła”", async () => {
    ctx.accessError = true;
    const res = await a.setQuestionVote("ev", S1, Q1, true);
    expect(res).toMatchObject({ status: "error" });
    expect(res.status === "error" && res.message).toMatch(/Spróbuj ponownie za chwilę/);
    expect(ops).toHaveLength(0);
  });

  it("błąd bazy przy odczycie uczestnika z cookie → „spróbuj za chwilę”, nie „sesja wygasła”", async () => {
    ctx.attendeeError = true;
    const results = [
      await a.askQuestion("ev", S1, idle, form({ content: "Pytanie?" })),
      await a.setQuestionVote("ev", S1, Q1, true),
      await a.rateSession("ev", S1, idle, form({ rating: "5" })),
    ];
    for (const res of results) {
      expect(res).toMatchObject({ status: "error" });
      expect(res.status === "error" && res.message).toMatch(/Spróbuj ponownie za chwilę/);
      expect(res.status === "error" && res.message).not.toMatch(/Sesja wygasła/);
    }
    expect(ops).toHaveLength(0);
  });
});

describe("pytania", () => {
  it("zapisuje pytanie z tożsamością z cookie i flagą anonimowości; zwraca je do pokazania od razu", async () => {
    const res = await a.askQuestion("ev", S1, idle, form({ content: "  Jak?  ", anonymous: "on" }));
    expect(res).toMatchObject({
      status: "success",
      question: { id: "q-new", content: "Jak?", author: null, is_mine: true, has_voted: false, vote_count: 0 },
    });
    expect(res.at).toMatch(/^\d{4}-\d{2}-\d{2}T/);
    // Klient nie używa daty pytania (ten sam kształt co w odświeżaniu …/state).
    expect(res.question).not.toHaveProperty("created_at");
    expect(ops[0]).toEqual({
      table: "questions",
      op: "insert",
      payload: { session_id: S1, attendee_id: "att1", content: "Jak?", is_anonymous: true, target_speaker_id: null },
    });
  });

  it("pytanie jawne: autor jak w widoku publicznym", async () => {
    const res = await a.askQuestion("ev", S1, idle, form({ content: "Jak?" }));
    expect(res.question?.author).toBe("Anna N.");
  });

  it("pytanie do panelisty: tylko prelegent tej sesji; adresat w zwróconym pytaniu", async () => {
    ctx.session = { id: S1, starts_at: null, questions_enabled: true, speakers: [{ id: "sp1", name: "Jan Kowalski" }] };
    expect(await a.askQuestion("ev", S1, idle, form({ content: "x", target_speaker_id: "sp-obcy" }))).toMatchObject({ status: "error" });
    expect(ops).toHaveLength(0);
    const res = await a.askQuestion("ev", S1, idle, form({ content: "x", target_speaker_id: "sp1" }));
    expect(res).toMatchObject({ status: "success", question: { target: "Jan Kowalski" } });
    expect(ops[0]).toMatchObject({ payload: { target_speaker_id: "sp1" } });
  });

  it("pytania wyłączone przez organizatora", async () => {
    ctx.session = { id: S1, starts_at: null, questions_enabled: false, speakers: [] };
    expect(await a.askQuestion("ev", S1, idle, form({ content: "x" }))).toMatchObject({ status: "error" });
    expect(await a.setQuestionVote("ev", S1, Q1, true)).toMatchObject({ status: "error" });
    expect(ops).toHaveLength(0);
  });

  it("limit pytań na sesję", async () => {
    questionCount = 10;
    expect(await a.askQuestion("ev", S1, idle, form({ content: "x" }))).toMatchObject({ status: "error" });
    expect(ops).toHaveLength(0);
  });

  it("limit przekroczony przy równoczesnych wysłaniach (wyzwalacz w bazie): komunikat o limicie", async () => {
    questionCount = 9;
    insertError = { code: "P0001", message: "question_limit_reached" };
    expect(await a.askQuestion("ev", S1, idle, form({ content: "x" }))).toEqual({
      status: "error",
      message: "Możesz zadać najwyżej 10 pytań do jednej sesji.",
    });
  });

  it("inny błąd zapisu: ogólny komunikat", async () => {
    insertError = { code: "23514", message: "questions_content_length" };
    expect(await a.askQuestion("ev", S1, idle, form({ content: "x" }))).toEqual({
      status: "error",
      message: "Nie udało się wysłać pytania. Spróbuj ponownie.",
    });
  });

  it("po zakończeniu eventu nie można pytać", async () => {
    ctx.event.status = "completed";
    expect(await a.askQuestion("ev", S1, idle, form({ content: "x" }))).toMatchObject({ status: "error" });
  });
});

describe("głosy na pytania", () => {
  it("nie można głosować na własne, ukryte ani odpowiedziane pytanie", async () => {
    rows.questions = { id: Q1, attendee_id: "att1", status: "pending", vote_count: 0 };
    expect(await a.setQuestionVote("ev", S1, Q1, true)).toMatchObject({ status: "error" });
    rows.questions = { id: Q1, attendee_id: "att2", status: "hidden", vote_count: 0 };
    expect(await a.setQuestionVote("ev", S1, Q1, true)).toMatchObject({ status: "error" });
    rows.questions = { id: Q1, attendee_id: "att2", status: "answered", vote_count: 3 };
    expect(await a.setQuestionVote("ev", S1, Q1, true)).toMatchObject({ status: "error" });
    expect(ops).toHaveLength(0);
  });

  it("głos według intencji: „tak” = insert bez duplikatu, zwraca licznik +1", async () => {
    rows.questions = { id: Q1, attendee_id: "att2", status: "pending", vote_count: 4 };
    const res = await a.setQuestionVote("ev", S1, Q1, true);
    expect(res).toMatchObject({ status: "success", voted: true, vote_count: 5 });
    expect(ops.at(-1)).toMatchObject({
      table: "question_votes",
      op: "upsert",
      payload: { question_id: Q1, attendee_id: "att1" },
      opts: { onConflict: "question_id,attendee_id", ignoreDuplicates: true },
    });
  });

  it("powtórzony głos „tak” (już był) nie cofa głosu i nie zmienia licznika", async () => {
    rows.questions = { id: Q1, attendee_id: "att2", status: "pending", vote_count: 4 };
    changedRows = 0;
    expect(await a.setQuestionVote("ev", S1, Q1, true)).toMatchObject({ status: "success", voted: true, vote_count: 4 });
    expect(ops.some((o) => o.op === "delete")).toBe(false);
  });

  it("dostęp z cache sali (jak answerPoll) — bez świeżego odczytu wydarzenia i sesji", async () => {
    rows.questions = { id: Q1, attendee_id: "att2", status: "pending", vote_count: 4 };
    expect(await a.setQuestionVote("ev", S1, Q1, true)).toMatchObject({ status: "success", vote_count: 5 });
    expect(ctx.freshReads).toBe(0);
  });

  it("cache mówi „nie ma sesji”, „bez live_qa” albo „pytania wyłączone”: sprawdza świeżo, zanim odmówi", async () => {
    rows.questions = { id: Q1, attendee_id: "att2", status: "pending", vote_count: 4 };
    ctx.cachedAccess = null;
    expect(await a.setQuestionVote("ev", S1, Q1, true)).toMatchObject({ status: "success" });
    expect(ctx.freshReads).toBe(1);

    // Organizator przed chwilą włączył pytania — cache jeszcze o tym nie wie.
    ctx.cachedAccess = { event: ctx.event, session: { ...ctx.session!, questions_enabled: false }, liveQa: true };
    expect(await a.setQuestionVote("ev", S1, Q1, true)).toMatchObject({ status: "success" });
    expect(ctx.freshReads).toBe(2);

    ops.length = 0;
    ctx.cachedAccess = { event: ctx.event, session: ctx.session, liveQa: false };
    ctx.liveQa = false;
    expect(await a.setQuestionVote("ev", S1, Q1, true)).toEqual({
      status: "error",
      message: "Ta funkcja nie jest dostępna dla tego wydarzenia.",
    });
    expect(ctx.freshReads).toBe(3);
    expect(ops).toHaveLength(0);
  });

  it("chwilowy błąd odczytu cache sali: głos idzie przez świeży odczyt dostępu, a nie przepada", async () => {
    rows.questions = { id: Q1, attendee_id: "att2", status: "pending", vote_count: 4 };
    ctx.liveError = true;
    expect(await a.setQuestionVote("ev", S1, Q1, true)).toMatchObject({ status: "success", vote_count: 5 });
    expect(ctx.freshReads).toBe(1);

    // Świeży odczyt też zawodzi: „spróbuj za chwilę”, bez zapisu.
    ops.length = 0;
    ctx.accessError = true;
    const res = await a.setQuestionVote("ev", S1, Q1, true);
    expect(res.status === "error" && res.message).toMatch(/Spróbuj ponownie za chwilę/);
    expect(ops).toHaveLength(0);
  });

  it("bez cookie: bez świeżego odczytu dostępu i bez zapisu", async () => {
    ctx.attendee = null;
    ctx.cachedAccess = null;
    expect(await a.setQuestionVote("ev", S1, Q1, true)).toMatchObject({ status: "error", message: expect.stringMatching(/Sesja wygasła/) });
    expect(ctx.freshReads).toBe(0);
    expect(ops).toHaveLength(0);
  });

  it("„nie” = delete, licznik −1 (nie poniżej zera)", async () => {
    rows.questions = { id: Q1, attendee_id: "att2", status: "selected", vote_count: 0 };
    expect(await a.setQuestionVote("ev", S1, Q1, false)).toMatchObject({ status: "success", voted: false, vote_count: 0 });
    expect(ops.at(-1)).toMatchObject({ table: "question_votes", op: "delete" });
  });
});

describe("ankiety i oceny", () => {
  it("odpowiedź w ankiecie: jedno wywołanie answer_poll z uczestnikiem z cookie", async () => {
    const res = await a.answerPoll("ev", S1, P1, "a", 1765880000123);
    expect(res).toMatchObject({ status: "success", at: expect.any(String) });
    expect(ops).toEqual([
      {
        table: "answer_poll",
        op: "rpc",
        payload: {
          p_attendee_id: "att1",
          p_event_id: "ev1",
          p_session_id: S1,
          p_poll_id: P1,
          p_option_id: "a",
          p_client_seq: 1765880000123,
        },
      },
    ]);
    // numer kolejny z telefonu: tylko dodatnia liczba całkowita, inaczej bez numeru
    for (const bad of [undefined, -1, 1.5, Number.NaN]) {
      ops.length = 0;
      await a.answerPoll("ev", S1, P1, "a", bad);
      expect(ops[0]).toMatchObject({ payload: { p_client_seq: null } });
    }
    // dostęp z cache sali — bez świeżych odczytów wydarzenia i sesji
    expect(ctx.freshReads).toBe(0);
  });

  it("ankieta zamknięta / zła opcja / brak sesji: błąd ostateczny (bez ponawiania)", async () => {
    rpcResult = { data: "closed", error: null };
    expect(await a.answerPoll("ev", S1, P1, "a")).toEqual({ status: "error", message: "Ankieta jest już zamknięta." });
    rpcResult = { data: "invalid_option", error: null };
    expect(await a.answerPoll("ev", S1, P1, "zzz")).toEqual({ status: "error", message: "Nieprawidłowa odpowiedź." });
    rpcResult = { data: "not_found", error: null };
    expect(await a.answerPoll("ev", S1, P1, "a")).toEqual({ status: "error", message: "Sesja nie istnieje." });
  });

  it("chwilowy błąd bazy przy zapisie: komunikat z flagą do ponowienia", async () => {
    rpcResult = { data: null, error: { code: "57014", message: "timeout" } };
    expect(await a.answerPoll("ev", S1, P1, "a")).toMatchObject({ status: "error", retryable: true });
    ctx.accessError = true;
    expect(await a.answerPoll("ev", S1, P1, "a")).toMatchObject({ status: "error", retryable: true });
  });

  it("błąd bazy przy odczycie uczestnika: ankieta ponawia (retryable), nie „sesja wygasła”", async () => {
    ctx.attendeeError = true;
    const res = await a.answerPoll("ev", S1, P1, "a");
    expect(res).toMatchObject({ status: "error", retryable: true });
    expect(res.status === "error" && res.message).toMatch(/Spróbuj ponownie za chwilę/);
    expect(res.status === "error" && res.message).not.toMatch(/Sesja wygasła/);
    expect(ops).toHaveLength(0);

    // Dawna ścieżka (bez funkcji answer_poll): drugi odczyt uczestnika pada — też ponowienie.
    ctx.attendeeCalls = 0;
    ctx.attendeeError = 2;
    rpcResult = { data: null, error: { code: "PGRST202", message: "not found" } };
    rows.polls = { id: P1, status: "open", options: [{ id: "a", label: "A" }] };
    const fallback = await a.answerPoll("ev", S1, P1, "a");
    expect(fallback).toMatchObject({ status: "error", retryable: true });
    expect(fallback.status === "error" && fallback.message).not.toMatch(/Sesja wygasła/);
    expect(ops.filter((o) => o.op !== "rpc")).toHaveLength(0);
  });

  it("bez cookie / uczestnik innego wydarzenia: bez zapisu i bez ponawiania", async () => {
    ctx.attendee = null;
    const res = await a.answerPoll("ev", S1, P1, "a");
    expect(res).toMatchObject({ status: "error" });
    expect(res.status === "error" && res.retryable).toBeFalsy();
    ctx.attendee = { id: "att1", event_id: "inny" };
    expect(await a.answerPoll("ev", S1, P1, "a")).toMatchObject({ status: "error" });
    expect(ops).toHaveLength(0);
  });

  it("cache sali mówi „nie ma sesji” albo „bez live_qa”: sprawdza świeżo, zanim odmówi", async () => {
    ctx.cachedAccess = null;
    expect(await a.answerPoll("ev", S1, P1, "a")).toMatchObject({ status: "success" });
    expect(ctx.freshReads).toBe(1);

    ctx.cachedAccess = { event: ctx.event, session: ctx.session, liveQa: false };
    ctx.liveQa = false;
    expect(await a.answerPoll("ev", S1, P1, "a")).toMatchObject({ status: "error" });
    expect(ctx.freshReads).toBe(2);
    expect(ops.filter((o) => o.op === "rpc")).toHaveLength(1);
  });

  it("bez funkcji answer_poll w bazie (migracja niewgrana): dawna ścieżka, nadal tylko otwarta ankieta i istniejąca opcja", async () => {
    rpcResult = { data: null, error: { code: "PGRST202", message: "not found" } };
    rows.polls = { id: P1, status: "closed", options: [{ id: "a", label: "A" }] };
    expect(await a.answerPoll("ev", S1, P1, "a")).toMatchObject({ status: "error" });
    rows.polls = { id: P1, status: "open", options: [{ id: "a", label: "A" }] };
    expect(await a.answerPoll("ev", S1, P1, "zzz")).toMatchObject({ status: "error" });
    expect(await a.answerPoll("ev", S1, P1, "a")).toMatchObject({ status: "success", at: expect.any(String) });
    expect(ops.filter((o) => o.op !== "rpc")).toEqual([
      {
        table: "poll_answers",
        op: "upsert",
        payload: { poll_id: P1, attendee_id: "att1", selected_option_id: "a" },
        opts: { onConflict: "poll_id,attendee_id" },
      },
    ]);
  });

  it("ocena: zakres 1–5, dopiero po starcie sesji", async () => {
    expect(await a.rateSession("ev", S1, idle, form({ rating: "7" }))).toMatchObject({ status: "error" });
    ctx.session = { id: S1, starts_at: "2999-01-01T10:00:00Z", questions_enabled: true, speakers: [] };
    expect(await a.rateSession("ev", S1, idle, form({ rating: "5" }))).toMatchObject({ status: "error" });
    ctx.session = { id: S1, starts_at: "2020-01-01T10:00:00Z", questions_enabled: true, speakers: [] };
    expect(await a.rateSession("ev", S1, idle, form({ rating: "4", comment: " ok " }))).toMatchObject({ status: "success" });
    expect(ops).toEqual([
      {
        table: "feedback",
        op: "upsert",
        payload: { session_id: S1, attendee_id: "att1", rating: 4, comment: "ok" },
        opts: { onConflict: "session_id,attendee_id" },
      },
    ]);
  });

  it("żadna akcja nie przelicza całej strony (bez revalidatePath)", async () => {
    rows.questions = { id: Q1, attendee_id: "att2", status: "pending", vote_count: 0 };
    rows.polls = { id: P1, status: "open", options: [{ id: "a", label: "A" }] };
    await a.askQuestion("ev", S1, idle, form({ content: "x" }));
    await a.setQuestionVote("ev", S1, Q1, true);
    await a.answerPoll("ev", S1, P1, "a");
    await a.rateSession("ev", S1, idle, form({ rating: "4" }));
    expect(revalidatePath).not.toHaveBeenCalled();
  });

  it("nowe pytanie wygasza wspólny cache sali dopiero po odpowiedzi (after), głosy/ankieta/ocena — nie", async () => {
    rows.questions = { id: Q1, attendee_id: "att2", status: "pending", vote_count: 0 };
    rows.polls = { id: P1, status: "open", options: [{ id: "a", label: "A" }] };
    await a.setQuestionVote("ev", S1, Q1, true);
    await a.answerPoll("ev", S1, P1, "a");
    await a.rateSession("ev", S1, idle, form({ rating: "4" }));
    expect(afterTasks).toHaveLength(0);

    expect(await a.askQuestion("ev", S1, idle, form({ content: "Jak?" }))).toMatchObject({ status: "success" });
    // Nie w trakcie akcji (wygaszenie tagu w akcji = pełny render strony w odpowiedzi).
    expect(invalidateSessionLive).not.toHaveBeenCalled();
    expect(afterTasks).toHaveLength(1);
    afterTasks[0]();
    expect(invalidateSessionLive).toHaveBeenCalledWith(S1);
  });

  it("nieudane pytanie (limit, błąd zapisu, odmowa) nie wygasza cache sali", async () => {
    questionCount = 10;
    await a.askQuestion("ev", S1, idle, form({ content: "x" }));
    questionCount = 0;
    insertError = { code: "23514", message: "questions_content_length" };
    await a.askQuestion("ev", S1, idle, form({ content: "x" }));
    insertError = null;
    ctx.attendee = null;
    await a.askQuestion("ev", S1, idle, form({ content: "x" }));
    expect(afterTasks).toHaveLength(0);
  });
});
