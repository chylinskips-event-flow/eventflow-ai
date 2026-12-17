import { describe, it, expect } from "vitest";
import {
  NO_LOCAL_CHANGES,
  PENDING_AT,
  applyLocalChanges,
  isNewerSnapshot,
  nextRefreshDelay,
  etagMatches,
  refreshBase,
  snapshotRefreshWindow,
  touchSnapshot,
  LIVE_IDLE_REFRESH_MS,
  LIVE_REFRESH_MS,
  pollRetryDelay,
  createPollSaver,
  POLL_ATTEMPT_TIMEOUT_MS,
  POLL_RETRY_BUDGET_MS,
  optimisticPollResults,
  pruneLocalChanges,
  type LiveSnapshot,
  type LocalChanges,
} from "@/lib/engagement-live-core";

const T0 = "2026-12-15T10:00:00.000Z";
const T1 = "2026-12-15T10:00:05.000Z";
const T2 = "2026-12-15T10:00:10.000Z";

function q(id: string, extra: Partial<LiveSnapshot["questions"][number]> = {}) {
  return {
    id,
    content: `Pytanie ${id}`,
    status: "pending" as const,
    vote_count: 0,
    author: null,
    target: null,
    is_mine: false,
    has_voted: false,
    ...extra,
  };
}

function snapshot(asOf: string, extra: Partial<LiveSnapshot> = {}): LiveSnapshot {
  return {
    asOf,
    flags: { canAsk: true, canRate: false, questionsEnabled: true },
    questions: [q("q1", { vote_count: 3 })],
    myQuestionCount: 0,
    poll: {
      id: "p1",
      question: "Kawa czy herbata?",
      status: "open",
      created_at: T0,
      total: 2,
      myOptionId: null,
      results: [
        { id: "a", label: "Kawa", votes: 1, percent: 50 },
        { id: "b", label: "Herbata", votes: 1, percent: 50 },
      ],
    },
    ...extra,
  };
}

describe("applyLocalChanges — moje kliknięcia widać od razu, cache ich nie cofa", () => {
  it("bez lokalnych zmian: migawka serwera bez zmian", () => {
    const s = snapshot(T1);
    expect(applyLocalChanges(s, NO_LOCAL_CHANGES)).toEqual(s);
  });

  it("głos zapisany po odczycie migawki: pokazujemy mój głos i licznik", () => {
    const local: LocalChanges = { ...NO_LOCAL_CHANGES, votes: { q1: { voted: true, vote_count: 4, at: T1 } } };
    const view = applyLocalChanges(snapshot(T0), local);
    expect(view.questions[0]).toMatchObject({ has_voted: true, vote_count: 4 });
  });

  it("migawka odczytana po zapisie głosu: wygrywa serwer (uwzględnia też głosy innych)", () => {
    const local: LocalChanges = { ...NO_LOCAL_CHANGES, votes: { q1: { voted: true, vote_count: 4, at: T1 } } };
    const view = applyLocalChanges(snapshot(T2, { questions: [q("q1", { vote_count: 9, has_voted: true })] }), local);
    expect(view.questions[0]).toMatchObject({ has_voted: true, vote_count: 9 });
  });

  it("zapis w toku (PENDING_AT) zawsze przykrywa migawkę", () => {
    const local: LocalChanges = { ...NO_LOCAL_CHANGES, votes: { q1: { voted: true, vote_count: 4, at: PENDING_AT } } };
    expect(applyLocalChanges(snapshot(T2), local).questions[0]).toMatchObject({ has_voted: true, vote_count: 4 });
  });

  it("moje nowe pytanie: dopisane, dopóki migawka go nie zawiera; licznik moich pytań rośnie", () => {
    const mine = q("q-new", { is_mine: true });
    const local: LocalChanges = { ...NO_LOCAL_CHANGES, asked: [{ question: mine, at: T1 }] };
    const view = applyLocalChanges(snapshot(T0), local);
    expect(view.questions.map((x) => x.id)).toEqual(["q1", "q-new"]);
    expect(view.myQuestionCount).toBe(1);
  });

  it("moje pytanie już w migawce (np. z innego odświeżenia): bez duplikatu", () => {
    const mine = q("q-new", { is_mine: true });
    const local: LocalChanges = { ...NO_LOCAL_CHANGES, asked: [{ question: mine, at: T1 }] };
    const view = applyLocalChanges(snapshot(T0, { questions: [q("q1"), mine], myQuestionCount: 1 }), local);
    expect(view.questions.map((x) => x.id)).toEqual(["q1", "q-new"]);
    expect(view.myQuestionCount).toBe(1);
  });

  it("odpowiedź w ankiecie: moja opcja i wyniki z nią, dopóki migawka jest starsza", () => {
    const local: LocalChanges = {
      ...NO_LOCAL_CHANGES,
      poll: { pollId: "p1", myOptionId: "a", ...optimisticPollResults(snapshot(T0).poll!.results, null, "a"), at: T1 },
    };
    const view = applyLocalChanges(snapshot(T0), local);
    expect(view.poll).toMatchObject({ myOptionId: "a", total: 3 });
    expect(view.poll!.results.map((r) => r.votes)).toEqual([2, 1]);
  });

  it("lokalna odpowiedź do innej ankiety (organizator otworzył nową) nie przykrywa nowej", () => {
    const local: LocalChanges = {
      ...NO_LOCAL_CHANGES,
      poll: { pollId: "p-stara", myOptionId: "a", results: [], total: 0, at: T1 },
    };
    expect(applyLocalChanges(snapshot(T0), local).poll).toMatchObject({ id: "p1", myOptionId: null, total: 2 });
  });

  it("ankieta zamknięta w migawce: lokalna odpowiedź jej nie przywraca", () => {
    const local: LocalChanges = {
      ...NO_LOCAL_CHANGES,
      poll: { pollId: "p1", myOptionId: "a", results: [], total: 0, at: T1 },
    };
    expect(applyLocalChanges(snapshot(T0, { poll: null }), local).poll).toBeNull();
  });
});

describe("pruneLocalChanges", () => {
  it("usuwa zmiany zawarte w migawce, zostawia nowsze i te w toku", () => {
    const local: LocalChanges = {
      votes: {
        stary: { voted: true, vote_count: 1, at: T0 },
        nowy: { voted: true, vote_count: 1, at: T2 },
        wToku: { voted: false, vote_count: 0, at: PENDING_AT },
      },
      poll: { pollId: "p1", myOptionId: "a", results: [], total: 0, at: T0 },
      asked: [
        { question: q("x"), at: T0 },
        { question: q("y"), at: T2 },
      ],
    };
    const pruned = pruneLocalChanges(T1, local);
    expect(Object.keys(pruned.votes).sort()).toEqual(["nowy", "wToku"]);
    expect(pruned.poll).toBeNull();
    expect(pruned.asked.map((a) => a.question.id)).toEqual(["y"]);
  });
});

describe("isNewerSnapshot", () => {
  it("starsza migawka (np. z cache sprzed renderu strony) nie zastępuje nowszej", () => {
    expect(isNewerSnapshot(snapshot(T1), snapshot(T0))).toBe(false);
    expect(isNewerSnapshot(snapshot(T1), snapshot(T1))).toBe(true);
    expect(isNewerSnapshot(snapshot(T1), snapshot(T2))).toBe(true);
  });
});

describe("optimisticPollResults", () => {
  const results = snapshot(T0).poll!.results;

  it("pierwsza odpowiedź: +1 do wybranej", () => {
    const r = optimisticPollResults(results, null, "b");
    expect(r.total).toBe(3);
    expect(r.results.map((x) => [x.votes, x.percent])).toEqual([[1, 33], [2, 67]]);
  });

  it("zmiana zdania: głos przechodzi, suma bez zmian", () => {
    const r = optimisticPollResults(results, "a", "b");
    expect(r.total).toBe(2);
    expect(r.results.map((x) => x.votes)).toEqual([0, 2]);
  });

  it("nieznana opcja i licznik zero: bez ujemnych wartości", () => {
    const zero = results.map((x) => ({ ...x, votes: 0, percent: 0 }));
    const r = optimisticPollResults(zero, "a", "zzz");
    expect(r.results.map((x) => x.votes)).toEqual([0, 0]);
  });
});

describe("nextRefreshDelay", () => {
  it("10 s z rozrzutem ±30%", () => {
    expect(nextRefreshDelay(0, 0)).toBe(7_000);
    expect(nextRefreshDelay(0, 0.5)).toBe(10_000);
    expect(nextRefreshDelay(0, 0.999999)).toBeLessThanOrEqual(13_000);
  });

  it("po błędach coraz rzadziej, najwyżej 60 s (± rozrzut)", () => {
    expect(nextRefreshDelay(1, 0.5)).toBe(20_000);
    expect(nextRefreshDelay(2, 0.5)).toBe(40_000);
    expect(nextRefreshDelay(10, 0.5)).toBe(60_000);
  });
});

describe("refreshBase — co 10 s tylko w czasie sesji albo przy otwartej ankiecie", () => {
  const START = Date.parse("2026-12-15T10:00:00.000Z");
  const END = Date.parse("2026-12-15T11:00:00.000Z");
  const MIN = 60_000;
  const w = (over: Partial<Parameters<typeof refreshBase>[1]> = {}) => ({
    eventLive: true,
    startsAt: "2026-12-15T10:00:00.000Z",
    endsAt: "2026-12-15T11:00:00.000Z",
    pollOpen: false,
    ...over,
  });

  it("wydarzenie live: od 10 min przed startem do 20 min po końcu — 10 s (granice włącznie)", () => {
    expect(refreshBase(START - 10 * MIN, w())).toBe(LIVE_REFRESH_MS);
    expect(refreshBase(START + 30 * MIN, w())).toBe(LIVE_REFRESH_MS);
    expect(refreshBase(END + 20 * MIN, w())).toBe(LIVE_REFRESH_MS);
    expect(LIVE_REFRESH_MS).toBe(10_000);
  });

  it("wydarzenie live, ale poza oknem sesji — 60 s", () => {
    expect(refreshBase(START - 10 * MIN - 1, w())).toBe(LIVE_IDLE_REFRESH_MS);
    expect(refreshBase(END + 20 * MIN + 1, w())).toBe(LIVE_IDLE_REFRESH_MS);
    expect(refreshBase(START - 24 * 60 * MIN, w())).toBe(LIVE_IDLE_REFRESH_MS);
    expect(LIVE_IDLE_REFRESH_MS).toBe(60_000);
  });

  it("wydarzenie opublikowane (bez przełączenia na live) — w godzinach sesji też 10 s, poza nimi 60 s", () => {
    expect(refreshBase(START + MIN, w({ eventLive: false }))).toBe(LIVE_REFRESH_MS);
    expect(refreshBase(END + 21 * MIN, w({ eventLive: false }))).toBe(LIVE_IDLE_REFRESH_MS);
  });

  it("otwarta ankieta — 10 s niezależnie od czasu i statusu", () => {
    expect(refreshBase(END + 5 * 60 * MIN, w({ pollOpen: true }))).toBe(LIVE_REFRESH_MS);
    expect(refreshBase(START - 5 * 60 * MIN, w({ eventLive: false, pollOpen: true }))).toBe(LIVE_REFRESH_MS);
  });

  it("sesja bez godzin (albo z nieczytelną datą) w trwającym wydarzeniu — jak dawniej 10 s", () => {
    expect(refreshBase(START, w({ startsAt: null }))).toBe(LIVE_REFRESH_MS);
    expect(refreshBase(START, w({ endsAt: null }))).toBe(LIVE_REFRESH_MS);
    expect(refreshBase(START, w({ startsAt: "bzdura" }))).toBe(LIVE_REFRESH_MS);
    expect(refreshBase(START, w({ startsAt: null, eventLive: false }))).toBe(LIVE_IDLE_REFRESH_MS);
  });

  it("z nextRefreshDelay: 60 s z rozrzutem, backoff nie przekracza 60 s", () => {
    expect(nextRefreshDelay(0, 0.5, LIVE_IDLE_REFRESH_MS)).toBe(60_000);
    expect(nextRefreshDelay(3, 0.5, LIVE_IDLE_REFRESH_MS)).toBe(60_000);
  });
});

describe("snapshotRefreshWindow — rytm z najnowszej migawki, a nie z renderu strony", () => {
  const START = Date.parse("2026-12-15T10:00:00.000Z");
  const rendered = { eventLive: false, startsAt: "2026-12-15T10:00:00.000Z", endsAt: "2026-12-15T11:00:00.000Z" };

  it("przed pierwszą migawką z trasy (render strony bez window) — wartości z propsów", () => {
    expect(snapshotRefreshWindow(snapshot(T0, { poll: null }), rendered)).toEqual({ ...rendered, pollOpen: false });
  });

  it("karta otwarta przed „live”: po przełączeniu wydarzenia migawka przestawia rytm na 10 s", () => {
    const noTimes = { ...rendered, startsAt: null, endsAt: null };
    const before = snapshot(T0, { poll: null });
    expect(refreshBase(START + 60_000, snapshotRefreshWindow(before, noTimes))).toBe(LIVE_IDLE_REFRESH_MS);
    const after = snapshot(T1, { poll: null, window: { ...noTimes, eventLive: true } });
    expect(refreshBase(START + 60_000, snapshotRefreshWindow(after, noTimes))).toBe(LIVE_REFRESH_MS);
  });

  it("przesunięta sesja: godziny z migawki; otwarta ankieta z migawki", () => {
    const moved = { eventLive: true, startsAt: "2026-12-15T14:00:00.000Z", endsAt: "2026-12-15T15:00:00.000Z" };
    const s = snapshot(T1, { poll: null, window: moved });
    expect(snapshotRefreshWindow(s, { ...rendered, eventLive: true })).toEqual({ ...moved, pollOpen: false });
    expect(refreshBase(START + 30 * 60_000, snapshotRefreshWindow(s, rendered))).toBe(LIVE_IDLE_REFRESH_MS);
    expect(snapshotRefreshWindow(snapshot(T1, { window: moved }), rendered).pollOpen).toBe(true);
  });

  it("304 (touchSnapshot) zachowuje okno z ostatniej migawki", () => {
    const s = snapshot(T0, { window: { ...rendered, eventLive: true } });
    expect(touchSnapshot(s, T1)?.window).toEqual({ ...rendered, eventLive: true });
  });
});

describe("etagMatches", () => {
  it("dokładny, z listy, słaby (W/) i *", () => {
    expect(etagMatches('"abc"', '"abc"')).toBe(true);
    expect(etagMatches('"x", "abc"', '"abc"')).toBe(true);
    expect(etagMatches('W/"abc"', '"abc"')).toBe(true);
    expect(etagMatches("*", '"abc"')).toBe(true);
  });
  it("brak nagłówka albo inny ETag — nie pasuje", () => {
    expect(etagMatches(null, '"abc"')).toBe(false);
    expect(etagMatches("", '"abc"')).toBe(false);
    expect(etagMatches('"abd"', '"abc"')).toBe(false);
  });
});

describe("touchSnapshot — 304: ta sama treść z nowszą chwilą odczytu", () => {
  it("przesuwa asOf, treść bez zmian", () => {
    const s = snapshot(T0);
    const t = touchSnapshot(s, T1);
    expect(t).toEqual({ ...s, asOf: T1 });
  });
  it("starszy, równy, brak albo niepoprawny nagłówek — null (bez zmiany stanu)", () => {
    const s = snapshot(T1);
    expect(touchSnapshot(s, T0)).toBeNull();
    expect(touchSnapshot(s, T1)).toBeNull();
    expect(touchSnapshot(s, null)).toBeNull();
    expect(touchSnapshot(s, "zzzz")).toBeNull();
  });
  it("po 304 lokalne kliknięcie sprzed odczytu wygasa jak przy pełnej migawce", () => {
    const local: LocalChanges = { ...NO_LOCAL_CHANGES, votes: { q1: { voted: true, vote_count: 4, at: T1 } } };
    const touched = touchSnapshot(snapshot(T0), T2)!;
    expect(pruneLocalChanges(touched.asOf, local).votes).toEqual({});
  });
});

describe("pollRetryDelay", () => {
  it("rośnie 1 s → 2 s → 4 s → 8 s i dalej nie rośnie", () => {
    expect([1, 2, 3, 4, 5, 9].map((n) => pollRetryDelay(n, 0.5))).toEqual([1000, 2000, 4000, 8000, 8000, 8000]);
  });
  it("losowy rozrzut od połowy do półtora raza (sala nie ponawia w tej samej sekundzie)", () => {
    expect(pollRetryDelay(3, 0)).toBe(2000);
    expect(pollRetryDelay(3, 0.999)).toBeLessThan(6000);
    expect(pollRetryDelay(3, 0.999)).toBeGreaterThan(5900);
  });
  it("w budżecie mieści się kilka prób", () => {
    let total = 0;
    let n = 0;
    while (total + pollRetryDelay(n + 1, 0.5) < POLL_RETRY_BUDGET_MS) total += pollRetryDelay(++n, 0.5);
    expect(n).toBeGreaterThanOrEqual(6);
  });
});

describe("createPollSaver", () => {
  type Res = Awaited<ReturnType<Parameters<typeof createPollSaver>[0]["save"]>>;
  function setup() {
    const calls: { option: string; seq: number; resolve: (r: Res) => void; reject: (e: unknown) => void }[] = [];
    const events: string[] = [];
    let nextId = 0;
    const timers = new Map<number, { fn: () => void; ms: number }>();
    let t = 1000;
    const saver = createPollSaver({
      save: (option, seq) => new Promise<Res>((resolve, reject) => calls.push({ option, seq, resolve, reject })),
      onConfirmed: (o, at) => events.push(`ok:${o}@${at}`),
      onFailed: (m) => events.push(`fail:${m}`),
      onBusy: (b) => events.push(`busy:${b}`),
      now: () => t,
      random: () => 0.25, // odstępy 750, 1500, 3000… (różne od 2 s „Zapisuję…” i 20 s limitu próby)
      schedule: (fn, ms) => {
        timers.set(++nextId, { fn, ms });
        return nextId;
      },
      cancel: (h) => void timers.delete(h as number),
    });
    const tick = () => new Promise((r) => setTimeout(r, 0));
    /** Oczekujące ponowienia (bez stałych 2 s i 20 s każdej próby). */
    const retries = () => [...timers.entries()].filter(([, x]) => x.ms !== 2000 && x.ms !== POLL_ATTEMPT_TIMEOUT_MS);
    const fire = (ms: number) => {
      const e = [...timers.entries()].find(([, x]) => x.ms === ms);
      if (!e) throw new Error(`brak timera ${ms}`);
      timers.delete(e[0]);
      e[1].fn();
    };
    return { saver, calls, events, retries, fire, tick, advance: (ms: number) => (t += ms) };
  }

  it("jedna próba naraz; w trakcie zapisu wysyła tylko OSTATNI wybór, po kolei, z rosnącym numerem", async () => {
    const { saver, calls, events, tick } = setup();
    expect(saver.choose("a")).toEqual({ first: true });
    expect(saver.choose("b")).toEqual({ first: false });
    expect(saver.choose("c")).toEqual({ first: false });
    expect(calls.map((c) => c.option)).toEqual(["a"]);
    calls[0].resolve({ status: "success", at: "T1" });
    await tick();
    expect(calls.map((c) => c.option)).toEqual(["a", "c"]); // „b” pominięte
    expect(calls[1].seq).toBeGreaterThan(calls[0].seq);
    calls[1].resolve({ status: "success", at: "T2" });
    await tick();
    expect(events).toEqual(["busy:false", "ok:c@T2"]);
  });

  it("chwilowy błąd i wyjątek sieci: ponawia z rosnącym odstępem, nowszy wybór czeka na ponowienie", async () => {
    const { saver, calls, events, retries, fire, tick } = setup();
    saver.choose("a");
    calls[0].resolve({ status: "error", message: "x", retryable: true });
    await tick();
    expect(retries().map(([, x]) => x.ms)).toEqual([750]);
    fire(750);
    calls[1].reject(new Error("504"));
    await tick();
    expect(retries().map(([, x]) => x.ms)).toEqual([1500]);
    saver.choose("b"); // czeka na ponowienie — nie wysyła od razu
    expect(calls).toHaveLength(2);
    fire(1500);
    expect(calls[2].option).toBe("b");
    expect(calls[2].seq).toBeGreaterThan(calls[0].seq);
    calls[2].resolve({ status: "success", at: "T" });
    await tick();
    expect(events).toEqual(["busy:true", "busy:true", "busy:false", "ok:b@T"]);
  });

  it("próba bez odpowiedzi: po 2 s „Zapisuję…”, po 20 s ponowienie", async () => {
    const { saver, calls, events, retries, fire, tick } = setup();
    saver.choose("a");
    fire(2000);
    expect(events).toEqual(["busy:true"]);
    fire(POLL_ATTEMPT_TIMEOUT_MS);
    await tick();
    expect(retries()).toHaveLength(1);
    expect(calls).toHaveLength(1); // porzucona próba może dojść później — numer chroni nowszy zapis
  });

  it("błąd ostateczny (ankieta zamknięta): bez ponawiania, komunikat; kolejny wybór zaczyna od nowa", async () => {
    const { saver, calls, events, retries, tick } = setup();
    saver.choose("a");
    calls[0].resolve({ status: "error", message: "Ankieta jest już zamknięta." });
    await tick();
    expect(retries()).toHaveLength(0);
    expect(events).toEqual(["busy:false", "fail:Ankieta jest już zamknięta."]);
    expect(saver.choose("b")).toEqual({ first: true });
  });

  it("błąd ostateczny starszego wyboru, gdy czeka nowszy: nowszy dostaje własną próbę", async () => {
    const { saver, calls, events, tick } = setup();
    saver.choose("a");
    saver.choose("b");
    calls[0].resolve({ status: "error", message: "Nieprawidłowa odpowiedź." });
    await tick();
    expect(calls.map((c) => c.option)).toEqual(["a", "b"]);
    calls[1].resolve({ status: "success", at: "T" });
    await tick();
    expect(events).toEqual(["busy:false", "ok:b@T"]);
  });

  it("po czasie na ponowienia: komunikat zamiast kolejnej próby", async () => {
    const { saver, calls, events, retries, tick, advance } = setup();
    saver.choose("a");
    advance(POLL_RETRY_BUDGET_MS + 1);
    calls[0].resolve({ status: "error", message: "Nie udało się zapisać odpowiedzi.", retryable: true });
    await tick();
    expect(retries()).toHaveLength(0);
    expect(events.at(-1)).toBe("fail:Nie udało się zapisać odpowiedzi.");
  });

  it("stop(): odpowiedź po zamknięciu strony nic nie robi", async () => {
    const { saver, calls, events, tick } = setup();
    saver.choose("a");
    saver.stop();
    calls[0].resolve({ status: "success", at: "T" });
    await tick();
    expect(events).toEqual([]);
  });
});
