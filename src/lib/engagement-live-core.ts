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

/**
 * Migawka z serwera; `asOf` = chwila odczytu części wspólnej (ISO, czas serwera).
 * `window` = aktualny status wydarzenia i godziny sesji (rytm odświeżania, refreshBase). Trasa …/state
 * dokłada go zawsze; brak tylko w migawce z renderu strony — wtedy klient bierze wartości z propsów.
 */
export type LiveSnapshot = Omit<ParticipantEngagement, "myFeedback"> & {
  asOf: string;
  flags: LiveFlags;
  window?: SessionWindow;
};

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

/** Rzadkie odświeżanie poza czasem sesji (dni przed wydarzeniem, po sesji, telefon leżący z otwartą kartą). */
export const LIVE_IDLE_REFRESH_MS = 60_000;
/** Częste odświeżanie zaczyna się tyle przed sesją… */
const ACTIVE_BEFORE_START_MS = 10 * 60_000;
/** …i kończy tyle po niej (pytania po wystąpieniu, spóźniona ankieta). */
const ACTIVE_AFTER_END_MS = 20 * 60_000;

export type RefreshWindow = {
  /** Wydarzenie ma status „live”. */
  eventLive: boolean;
  /** Początek i koniec sesji (ISO); null = brak godziny w programie. */
  startsAt: string | null;
  endsAt: string | null;
  /** Trwa otwarta ankieta — wyniki zmieniają się co chwilę. */
  pollOpen: boolean;
};

/** Status wydarzenia i godziny sesji (bez ankiety — ta wynika z samej migawki). */
export type SessionWindow = Omit<RefreshWindow, "pollOpen">;

/**
 * Okno odświeżania dla pokazywanej migawki: najnowsze wartości z trasy …/state (organizator przełączył
 * wydarzenie na „live”, sesję przesunięto), a przed pierwszą migawką — te z renderu strony (`fallback`).
 */
export function snapshotRefreshWindow(snapshot: LiveSnapshot, fallback: SessionWindow): RefreshWindow {
  return { ...(snapshot.window ?? fallback), pollOpen: snapshot.poll !== null };
}

/**
 * Podstawowy odstęp odświeżania (przed rozrzutem i backoffem z nextRefreshDelay): co ok. 10 s, gdy trwa
 * otwarta ankieta albo teraz mieści się w [start − 10 min, koniec + 20 min] — niezależnie od tego, czy
 * organizator przełączył wydarzenie na „live” (wielu zostawia „opublikowane”); w innym razie co ok. 60 s.
 * Sesja bez godzin: co 10 s w wydarzeniu „live” (jak dawniej), w opublikowanym co 60 s.
 * `now` w ms (zegar telefonu — przy rozjechanym zegarze najwyżej wcześniej albo później przejdzie na 10 s).
 */
export function refreshBase(now: number, w: RefreshWindow): number {
  if (w.pollOpen) return LIVE_REFRESH_MS;
  const start = w.startsAt ? Date.parse(w.startsAt) : Number.NaN;
  const end = w.endsAt ? Date.parse(w.endsAt) : Number.NaN;
  if (Number.isNaN(start) || Number.isNaN(end)) return w.eventLive ? LIVE_REFRESH_MS : LIVE_IDLE_REFRESH_MS;
  return now >= start - ACTIVE_BEFORE_START_MS && now <= end + ACTIVE_AFTER_END_MS
    ? LIVE_REFRESH_MS
    : LIVE_IDLE_REFRESH_MS;
}

/**
 * Nagłówek z chwilą odczytu (`asOf`) przy odpowiedzi 304 trasy …/state: treść bez zmian, ale odczytana
 * później — klient przesuwa `asOf` pokazywanej migawki (inaczej lokalne kliknięcia nie wygasłyby).
 */
export const SNAPSHOT_AS_OF_HEADER = "X-Snapshot-As-Of";

/** Czy nagłówek If-None-Match (lista, `*`, słabe W/) pasuje do ETag-a odpowiedzi. */
export function etagMatches(ifNoneMatch: string | null, etag: string): boolean {
  if (!ifNoneMatch) return false;
  const strip = (t: string) => t.trim().replace(/^W\//, "");
  const wanted = strip(etag);
  return ifNoneMatch.split(",").some((t) => t.trim() === "*" || strip(t) === wanted);
}

/** Migawka po 304: ta sama treść z nowszą chwilą odczytu; null = nagłówka brak albo nie jest nowsza. */
export function touchSnapshot(current: LiveSnapshot, asOf: string | null): LiveSnapshot | null {
  if (!asOf || !/^\d{4}-\d{2}-\d{2}T/.test(asOf) || !(asOf > current.asOf)) return null;
  return { ...current, asOf };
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

/** Pojedyncza próba zapisu, która nie odpowiada w tym czasie, liczy się jak chwilowy błąd (ponowienie). */
export const POLL_ATTEMPT_TIMEOUT_MS = 20_000;
/** Po tym czasie trwającej próby pokazujemy „Zapisuję…”. */
const POLL_BUSY_AFTER_MS = 2_000;

export type PollSaverDeps = {
  /**
   * Zapis odpowiedzi na serwerze (akcja answerPoll). `seq` rośnie z każdym wyborem — baza nie nadpisze
   * nowszej odpowiedzi starszą (np. spóźnionym żądaniem sprzed zerwanego połączenia). Wyjątek = błąd sieci.
   */
  save: (optionId: string, seq: number) => Promise<PollSaveResult>;
  /** Serwer potwierdził ostatni wybór; `at` = chwila zapisu. */
  onConfirmed: (optionId: string, at: string) => void;
  /** Błąd ostateczny albo koniec czasu na ponowienia — ostatni wybór nie został zapisany. */
  onFailed: (message: string) => void;
  /** Zapis trwa dłużej niż chwilę albo czeka na ponowienie (true) / skończył się (false). */
  onBusy: (busy: boolean) => void;
  now?: () => number;
  random?: () => number;
  schedule?: (fn: () => void, ms: number) => unknown;
  cancel?: (handle: unknown) => void;
};

export type PollSaver = { choose(optionId: string): { first: boolean }; stop(): void };

/**
 * Zapis odpowiedzi w ankiecie z telefonu: najwyżej jedna próba naraz i zawsze ostatni wybór
 * (szybkie przeklikanie opcji wysyła tylko ostatnią), chwilowe błędy i zbyt długie próby ponawiane
 * z losowym odstępem (pollRetryDelay) do POLL_RETRY_BUDGET_MS od pierwszego niepotwierdzonego wyboru.
 * Każdy wybór ma rosnący numer (seq): nawet gdy porzucona próba dotrze do bazy później, nie nadpisze nowszej.
 */
export function createPollSaver(deps: PollSaverDeps): PollSaver {
  const now = deps.now ?? Date.now;
  const random = deps.random ?? Math.random;
  const schedule = deps.schedule ?? ((fn: () => void, ms: number) => setTimeout(fn, ms));
  const cancel = deps.cancel ?? ((h: unknown) => clearTimeout(h as ReturnType<typeof setTimeout>));
  let desired: { optionId: string; seq: number } | null = null;
  let lastSeq = 0;
  let inFlight = false;
  let timer: unknown = null;
  let attempt = 0;
  let startedAt = 0;
  let stopped = false;

  function attemptSave(optionId: string, seq: number): Promise<PollSaveResult> {
    const timeout: PollSaveResult = { status: "error", message: "Brak połączenia. Spróbuj ponownie.", retryable: true };
    let busy: unknown = null;
    let limit: unknown = null;
    return new Promise<PollSaveResult>((resolve) => {
      busy = schedule(() => deps.onBusy(true), POLL_BUSY_AFTER_MS);
      limit = schedule(() => resolve(timeout), POLL_ATTEMPT_TIMEOUT_MS);
      deps.save(optionId, seq).then(resolve, () => resolve(timeout));
    }).finally(() => {
      cancel(busy);
      cancel(limit);
    });
  }

  async function send(): Promise<void> {
    timer = null;
    if (stopped || inFlight || desired === null) return;
    const sent = desired;
    inFlight = true;
    const res = await attemptSave(sent.optionId, sent.seq);
    inFlight = false;
    if (stopped) return;

    if (res.status === "success") {
      if (desired !== sent) return send(); // w trakcie zapisu wybrano inną opcję — od razu
      desired = null;
      deps.onBusy(false);
      deps.onConfirmed(sent.optionId, res.at);
      return;
    }
    if (res.retryable && now() - startedAt < POLL_RETRY_BUDGET_MS) {
      attempt += 1;
      deps.onBusy(true);
      timer = schedule(() => void send(), pollRetryDelay(attempt, random()));
      return;
    }
    if (desired !== sent) {
      // Nie udał się starszy wybór, ale czeka nowszy — dostaje własną próbę i własny czas.
      startedAt = now();
      attempt = 0;
      return send();
    }
    desired = null;
    deps.onBusy(false);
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
      lastSeq = Math.max(now(), lastSeq + 1);
      desired = { optionId, seq: lastSeq };
      // Zapis w toku albo czeka na ponowienie — wyśle wtedy ten (ostatni) wybór.
      if (!inFlight && timer === null) void send();
      return { first };
    },
    /** Koniec (strona sesji zamknięta): bez dalszych prób i bez wywołań zwrotnych. */
    stop() {
      stopped = true;
      if (timer !== null) cancel(timer);
      timer = null;
    },
  };
}
