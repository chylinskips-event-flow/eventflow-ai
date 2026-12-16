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
