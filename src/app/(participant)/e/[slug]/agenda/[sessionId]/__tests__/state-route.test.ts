import { describe, it, expect, vi, beforeEach } from "vitest";

const SID = "11111111-2222-4333-8444-555555555555";
const ctx = {
  attendee: { id: "att1", event_id: "ev1" } as null | { id: string; event_id: string },
  access: null as null | {
    event: { id: string; status: string };
    session: { starts_at: string | null; ends_at: string | null; questions_enabled: boolean };
    liveQa: boolean;
  },
  fail: null as null | "attendee" | "live" | "votes",
  mineCalls: [] as unknown[][],
  votes: ["q2"] as string[],
  answer: "b" as string | null,
};
const shared = {
  asOf: "2026-12-15T10:00:00.000Z",
  questions: [
    { id: "q1", attendee_id: "att1", content: "Moje", status: "pending", vote_count: 1, created_at: "2026-12-15T09:00:00.000Z", author: "Anna N.", target: null },
    { id: "q2", attendee_id: "att2", content: "Cudze", status: "selected", vote_count: 5, created_at: "2026-12-15T09:01:00.000Z", author: null, target: null },
    { id: "q3", attendee_id: "att1", content: "Ukryte przez moderację", status: "hidden", vote_count: 0, created_at: "2026-12-15T09:02:00.000Z", author: null, target: null },
  ],
  poll: { id: "p1", question: "?", status: "open", created_at: "2026-12-15T09:00:00.000Z", total: 0, results: [] },
  // Wspólny stan nie zawiera już ukrytych (q3 zostaje wyżej tylko jako zabezpieczenie) — liczba na autora.
  hiddenByAuthor: { att1: 1 } as Record<string, number>,
};

vi.mock("@/lib/attendee-session", async () => {
  const { TransientDbError } = await import("@/lib/db-errors");
  return {
    getCurrentAttendee: async () => {
      if (ctx.fail === "attendee") throw new TransientDbError("attendee", "57014");
      return ctx.attendee;
    },
  };
});
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => ({}) }));
vi.mock("@/lib/engagement-live", () => ({
  getSessionLiveCached: async () => {
    if (ctx.fail === "live") throw new Error("db");
    return { asOf: shared.asOf, access: ctx.access, shared: ctx.access?.liveQa ? shared : null };
  },
}));
vi.mock("@/lib/engagement", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/engagement")>()),
  readMySessionState: async (...args: unknown[]) => {
    ctx.mineCalls.push(args);
    if (ctx.fail === "votes") throw new Error("db");
    const pollId = args[2];
    return { votedQuestionIds: ctx.votes, myOptionId: pollId ? ctx.answer : null, myFeedback: { rating: 5, comment: "x" } };
  },
}));

const { GET } = await import("../state/route");
function access(
  over: { status?: string; starts_at?: string | null; ends_at?: string | null; questions_enabled?: boolean; liveQa?: boolean } = {},
) {
  return {
    event: { id: "ev1", status: over.status ?? "live" },
    session: {
      starts_at: over.starts_at ?? "2020-01-01T10:00:00Z",
      ends_at: over.ends_at === undefined ? "2020-01-01T11:00:00Z" : over.ends_at,
      questions_enabled: over.questions_enabled ?? true,
    },
    liveQa: over.liveQa ?? true,
  };
}
const call = (sessionId = SID, headers?: Record<string, string>) =>
  GET(new Request("http://x", { headers }), { params: Promise.resolve({ slug: "konf", sessionId }) });

beforeEach(() => {
  ctx.attendee = { id: "att1", event_id: "ev1" };
  ctx.access = access();
  ctx.fail = null;
  ctx.mineCalls = [];
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("GET …/agenda/[sessionId]/state", () => {
  it("zwraca widok uczestnika: bez ukrytych pytań i bez identyfikatorów autorów; prywatny, bez cache", async () => {
    const res = await call();
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("private, no-store");
    const body = await res.json();
    expect(body.asOf).toBe(shared.asOf);
    expect(body.questions.map((q: { id: string }) => q.id)).toEqual(["q2", "q1"]);
    expect(body.questions[0]).toMatchObject({ has_voted: true, is_mine: false });
    expect(body.questions[1]).toMatchObject({ has_voted: false, is_mine: true });
    // Ukryte pytania liczą się do limitu „moich”, ale ich treść nie wychodzi.
    expect(body.myQuestionCount).toBe(2);
    expect(JSON.stringify(body)).not.toContain("Ukryte przez moderację");
    expect(JSON.stringify(body)).not.toContain("att2");
    expect(body.poll).toMatchObject({ id: "p1", myOptionId: "b" });
    expect(body).not.toHaveProperty("myFeedback");
    expect(body.flags).toEqual({ canAsk: true, canRate: true, questionsEnabled: true });
    // Klient nie używa daty pytania — nie wysyłamy jej co 10 s.
    for (const q of body.questions) expect(q).not.toHaveProperty("created_at");
  });

  it("ETag z treści; If-None-Match zgodny → 304 bez ciała, prywatny, z nową chwilą odczytu", async () => {
    const first = await call();
    const etag = first.headers.get("etag");
    expect(etag).toMatch(/^"[A-Za-z0-9_-]+"$/);
    expect(first.headers.get("x-snapshot-as-of")).toBe(shared.asOf);

    const prevAsOf = shared.asOf;
    shared.asOf = "2026-12-15T10:00:05.000Z"; // cache sali odświeżony, treść ta sama
    try {
      const second = await call(SID, { "If-None-Match": etag! });
      expect(second.status).toBe(304);
      expect(await second.text()).toBe("");
      expect(second.headers.get("etag")).toBe(etag);
      expect(second.headers.get("cache-control")).toBe("private, no-store");
      expect(second.headers.get("x-snapshot-as-of")).toBe("2026-12-15T10:00:05.000Z");
    } finally {
      shared.asOf = prevAsOf;
    }
  });

  it("zmiana treści (mój głos, flagi) albo obcy ETag → 200 z nowym ETag-iem", async () => {
    const etag = (await call()).headers.get("etag")!;
    ctx.votes = [];
    try {
      const changed = await call(SID, { "If-None-Match": etag });
      expect(changed.status).toBe(200);
      expect(changed.headers.get("etag")).not.toBe(etag);
    } finally {
      ctx.votes = ["q2"];
    }
    ctx.access = access({ questions_enabled: false });
    expect((await call(SID, { "If-None-Match": etag })).status).toBe(200);
    ctx.access = access();
    expect((await call(SID, { "If-None-Match": '"inny"' })).status).toBe(200);
  });

  it("flagi liczone przy każdym odświeżeniu: sesja przyszła, pytania wyłączone, wydarzenie zakończone", async () => {
    ctx.access = access({ starts_at: "2999-01-01T10:00:00Z", questions_enabled: false });
    expect((await (await call()).json()).flags).toEqual({ canAsk: true, canRate: false, questionsEnabled: false });
    ctx.access = access({ status: "completed" });
    expect((await (await call()).json()).flags).toEqual({ canAsk: false, canRate: true, questionsEnabled: true });
  });

  it("okno odświeżania (status wydarzenia, godziny sesji) w każdej migawce; jego zmiana zmienia ETag", async () => {
    ctx.access = access({ status: "published" });
    const before = await call();
    expect((await before.clone().json()).window).toEqual({
      eventLive: false,
      startsAt: "2020-01-01T10:00:00Z",
      endsAt: "2020-01-01T11:00:00Z",
    });
    const etag = before.headers.get("etag")!;

    // Organizator przełączył wydarzenie na „live” — karta otwarta wcześniej dostaje nowe okno.
    ctx.access = access({ status: "live" });
    const live = await call(SID, { "If-None-Match": etag });
    expect(live.status).toBe(200);
    expect((await live.json()).window).toMatchObject({ eventLive: true });

    // Przesunięcie sesji też zmienia treść (i ETag).
    ctx.access = access({ status: "published", starts_at: "2020-01-01T12:00:00Z", ends_at: null });
    const moved = await call(SID, { "If-None-Match": etag });
    expect(moved.status).toBe(200);
    expect((await moved.json()).window).toEqual({ eventLive: false, startsAt: "2020-01-01T12:00:00Z", endsAt: null });
  });

  it("„moje” dane jednym odczytem: uczestnik z cookie, ankieta ze wspólnego stanu, bez oceny", async () => {
    await call();
    expect(ctx.mineCalls).toEqual([[SID, "att1", "p1", { withFeedback: false }]]);
  });

  it("bez cookie uczestnika: 401 (także gdy wspólny cache akurat zawiódł) i bez odczytu „moich” danych", async () => {
    ctx.attendee = null;
    expect((await call()).status).toBe(401);
    ctx.fail = "live";
    expect((await call()).status).toBe(401);
    expect(ctx.mineCalls).toEqual([]);
  });

  it("uczestnik innego wydarzenia, brak sesji albo plan bez Q&A: 404", async () => {
    ctx.attendee = { id: "att1", event_id: "inne" };
    expect((await call()).status).toBe(404);
    ctx.attendee = { id: "att1", event_id: "ev1" };
    ctx.access = null;
    expect((await call()).status).toBe(404);
    ctx.access = access({ liveQa: false });
    expect((await call()).status).toBe(404);
  });

  it("niepoprawny identyfikator sesji: 404 bez zapytań", async () => {
    expect((await call("nie-uuid")).status).toBe(404);
  });

  it("błąd bazy: 503 (klient zostaje przy tym, co pokazuje), a nie pusta lista", async () => {
    for (const fail of ["live", "votes"] as const) {
      ctx.fail = fail;
      expect((await call()).status).toBe(503);
    }
  });

  it("błąd bazy przy odczycie uczestnika z cookie: 503, a nie 401 (to nie wylogowanie)", async () => {
    ctx.fail = "attendee";
    const res = await call();
    expect(res.status).toBe(503);
    expect(await res.json()).toEqual({ error: "unavailable" });
    expect(res.headers.get("cache-control")).toBe("private, no-store");
  });
});
