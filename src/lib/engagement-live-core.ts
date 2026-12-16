// Strona sesji na żywo — czysta logika klienta (bez I/O), testowalna jednostkowo.
// Serwer: src/lib/engagement-live.ts (wspólny cache) i trasa …/agenda/[sessionId]/state.
//
// Model: serwer co ok. 10 s oddaje migawkę sesji z chwilą odczytu (`asOf`). Część wspólna
// (pytania, liczniki, wyniki ankiety) bywa o kilka sekund starsza, bo jest w krótkim cache.
// Własne kliknięcia uczestnika (głos, odpowiedź w ankiecie, nowe pytanie) pokazujemy od razu
// jako „lokalne zmiany” z chwilą zapisu z serwera (`at`) i trzymamy je, dopóki nie przyjdzie
// migawka odczytana po tym zapisie. Dzięki temu cache nie „cofa” świeżego kliknięcia.
import { pollResults, type PollOption } from "@/lib/engagement-core";
import type { ParticipantEngagement, ParticipantQuestion } from "@/lib/engagement";

/**
 * Co uczestnik może teraz zrobić. Liczone przy każdym odświeżeniu (czas i status wydarzenia
 * się zmieniają: sesja się zaczyna → ocena; organizator wyłącza pytania → znika formularz).
 */
export type LiveFlags = { canAsk: boolean; canRate: boolean; questionsEnabled: boolean };

/** Migawka z serwera; `asOf` = chwila odczytu części wspólnej (ISO, czas serwera). */
export type LiveSnapshot = Omit<ParticipantEngagement, "myFeedback"> & { asOf: string; flags: LiveFlags };

/** Zapis w toku: jeszcze bez chwili zapisu z serwera — trzymany do odpowiedzi akcji. */
export const PENDING_AT = "9999-12-31T23:59:59.999Z";

export type LocalChanges = {
  votes: Record<string, { voted: boolean; vote_count: number; at: string }>;
  poll: { pollId: string; myOptionId: string; results: PollResultsView; total: number; at: string } | null;
  asked: { question: ParticipantQuestion; at: string }[];
};

type PollResultsView = NonNullable<ParticipantEngagement["poll"]>["results"];

export const NO_LOCAL_CHANGES: LocalChanges = { votes: {}, poll: null, asked: [] };

/** Migawka jest nowsza od zapisu, jeśli odczytano ją po nim (ISO z toISOString porównuje się leksykalnie). */
function covers(snapshotAsOf: string, at: string): boolean {
  return snapshotAsOf >= at;
}

/** Nakłada lokalne zmiany na migawkę serwera (to, co widzi uczestnik). */
export function applyLocalChanges(server: LiveSnapshot, local: LocalChanges): LiveSnapshot {
  const ids = new Set(server.questions.map((q) => q.id));
  const questions = server.questions.map((q) => {
    const v = local.votes[q.id];
    if (!v || covers(server.asOf, v.at)) return q;
    return { ...q, has_voted: v.voted, vote_count: v.vote_count };
  });
  const pendingAsked = local.asked.filter((a) => !covers(server.asOf, a.at) && !ids.has(a.question.id));
  for (const a of pendingAsked) questions.push(a.question);

  let poll = server.poll;
  const lp = local.poll;
  if (poll && lp && lp.pollId === poll.id && !covers(server.asOf, lp.at)) {
    poll = { ...poll, myOptionId: lp.myOptionId, results: lp.results, total: lp.total };
  }

  return {
    ...server,
    questions,
    myQuestionCount: server.myQuestionCount + pendingAsked.length,
    poll,
  };
}

/** Usuwa lokalne zmiany, które migawka serwera już zawiera. */
export function pruneLocalChanges(serverAsOf: string, local: LocalChanges): LocalChanges {
  const votes: LocalChanges["votes"] = {};
  for (const [id, v] of Object.entries(local.votes)) if (!covers(serverAsOf, v.at)) votes[id] = v;
  return {
    votes,
    poll: local.poll && !covers(serverAsOf, local.poll.at) ? local.poll : null,
    asked: local.asked.filter((a) => !covers(serverAsOf, a.at)),
  };
}

/** Starsza migawka niż pokazywana nie zastępuje nowszej (np. cache starszy niż render strony). */
export function isNewerSnapshot(current: LiveSnapshot, incoming: LiveSnapshot): boolean {
  return incoming.asOf >= current.asOf;
}

/** Wyniki ankiety po zmianie mojej odpowiedzi (z `previous` na `next`), od razu, przed odświeżeniem. */
export function optimisticPollResults(
  results: PollResultsView,
  previous: string | null,
  next: string,
): { results: PollResultsView; total: number } {
  const counts: Record<string, number> = {};
  for (const r of results) counts[r.id] = r.votes;
  if (previous === next) return pollResults(results.map(toOption), counts);
  if (previous && counts[previous] !== undefined) counts[previous] = Math.max(0, counts[previous] - 1);
  if (counts[next] !== undefined) counts[next] += 1;
  return pollResults(results.map(toOption), counts);
}

function toOption(r: PollResultsView[number]): PollOption {
  return { id: r.id, label: r.label };
}

export const LIVE_REFRESH_MS = 10_000;
/** Odświeżenie, które nie odpowiada w tym czasie, przerywamy (inaczej zawieszone żądanie zatrzymałoby odświeżanie). */
export const LIVE_REQUEST_TIMEOUT_MS = 15_000;
const MAX_BACKOFF_MS = 60_000;

/**
 * Opóźnienie do następnego odświeżenia: 10 s z rozrzutem ±30% (telefony z jednej sali nie pytają
 * w tej samej sekundzie), a po kolejnych błędach coraz dłużej, najwyżej 60 s.
 * `random` w [0, 1) — wstrzykiwane w testach.
 */
export function nextRefreshDelay(failures: number, random: number, base = LIVE_REFRESH_MS): number {
  const backoff = Math.min(base * 2 ** Math.max(0, failures), MAX_BACKOFF_MS);
  return Math.round(backoff * (0.7 + 0.6 * random));
}

/**
 * Ponawianie odpowiedzi w ankiecie. Gdy cała sala odpowiada naraz, część zapisów kończy się chwilowym
 * błędem (504, zerwane połączenie). Telefon ponawia sam, z rosnącym i losowym odstępem, żeby kolejne
 * próby sali nie trafiły znowu w tę samą sekundę. Po tym czasie od pierwszej próby — komunikat o błędzie.
 */
export const POLL_RETRY_BUDGET_MS = 60_000;
const POLL_RETRY_BASE_MS = 1_000;
const POLL_RETRY_MAX_MS = 8_000;

/**
 * Odstęp przed próbą nr `attempt` (1 = pierwsze ponowienie): 1 s, 2 s, 4 s, potem 8 s, każdy
 * losowo od połowy do półtora raza. `random` w [0, 1) — wstrzykiwane w testach.
 */
export function pollRetryDelay(attempt: number, random: number): number {
  const base = Math.min(POLL_RETRY_BASE_MS * 2 ** Math.max(0, attempt - 1), POLL_RETRY_MAX_MS);
  return Math.round(base * (0.5 + random));
}

export type PollSaveResult = { status: "success"; at: string } | { status: "error"; message: string; retryable?: boolean };

export type PollSaverDeps = {
  /** Zapis odpowiedzi na serwerze (akcja answerPoll). Wyjątek = chwilowy błąd sieci. */
  save: (optionId: string) => Promise<PollSaveResult>;
  /** Serwer potwierdził ostatni wybór; `at` = chwila zapisu. */
  onConfirmed: (optionId: string, at: string) => void;
  /** Błąd ostateczny albo koniec czasu na ponowienia — wybór nie został zapisany. */
  onFailed: (message: string) => void;
  /** Czeka na ponowienie (true) / skończyło (false). */
  onRetrying: (retrying: boolean) => void;
  now?: () => number;
  random?: () => number;
  schedule?: (fn: () => void, ms: number) => unknown;
  cancel?: (handle: unknown) => void;
};

/**
 * Zapis odpowiedzi w ankiecie z telefonu: najwyżej jedna próba naraz i zawsze ostatni wybór
 * (szybkie przeklikanie opcji wysyła tylko ostatnią), chwilowe błędy ponawiane z losowym odstępem
 * (pollRetryDelay) do POLL_RETRY_BUDGET_MS od pierwszego niepotwierdzonego wyboru.
 * Próby lecą po kolei, więc starsza odpowiedź nigdy nie nadpisze nowszej.
 */
export function createPollSaver(deps: PollSaverDeps) {
  const now = deps.now ?? Date.now;
  const random = deps.random ?? Math.random;
  const schedule = deps.schedule ?? ((fn: () => void, ms: number) => setTimeout(fn, ms));
  const cancel = deps.cancel ?? ((h: unknown) => clearTimeout(h as ReturnType<typeof setTimeout>));
  let desired: string | null = null;
  let inFlight = false;
  let timer: unknown = null;
  let attempt = 0;
  let startedAt = 0;
  let stopped = false;

  async function send(): Promise<void> {
    timer = null;
    if (stopped || inFlight || desired === null) return;
    const optionId = desired;
    inFlight = true;
    let res: PollSaveResult;
    try {
      res = await deps.save(optionId);
    } catch {
      res = { status: "error", message: "Brak połączenia. Spróbuj ponownie.", retryable: true };
    }
    inFlight = false;
    if (stopped) return;

    if (res.status === "success") {
      if (desired !== optionId) return send(); // w trakcie zapisu wybrano inną opcję — od razu
      desired = null;
      deps.onRetrying(false);
      deps.onConfirmed(optionId, res.at);
      return;
    }
    if (res.retryable && now() - startedAt < POLL_RETRY_BUDGET_MS) {
      attempt += 1;
      deps.onRetrying(true);
      timer = schedule(() => void send(), pollRetryDelay(attempt, random()));
      return;
    }
    desired = null;
    deps.onRetrying(false);
    deps.onFailed(res.message);
  }

  return {
    /** Nowy wybór. `first` = pierwszy niepotwierdzony (zapamiętaj stan do cofnięcia przy błędzie). */
    choose(optionId: string): { first: boolean } {
      const first = desired === null;
      if (first) {
        startedAt = now();
        attempt = 0;
      }
      desired = optionId;
      // Zapis w toku albo czeka na ponowienie — wyśle wtedy ten (ostatni) wybór.
      if (!inFlight && timer === null) void send();
      return { first };
    },
    /** Koniec (karta zniknęła): bez dalszych prób i bez wywołań zwrotnych. */
    stop() {
      stopped = true;
      if (timer !== null) cancel(timer);
      timer = null;
    },
  };
}
