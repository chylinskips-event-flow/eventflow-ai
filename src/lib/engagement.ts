// Q&A, ankiety i oceny sesji — odczyty (service_role).
// KAŻDĄ funkcję wywoływać dopiero po autoryzacji: getCurrentAttendee() (uczestnik),
// getOwnEvent() (organizator) albo tokenem rzutnika (getQaProjectorState).
import { createAdminClient } from "@/lib/supabase/admin";
import { isMissingDbFunction, TransientDbError } from "@/lib/db-errors";
import { dedupeById, selectAllById } from "@/lib/paginate";
import {
  parsePollOptions,
  pollResults,
  publicAuthorName,
  ratingSummary,
  sortQuestions,
  type PollOptionResult,
  type PollStatus,
  type QuestionStatus,
  type RatingSummary,
} from "@/lib/engagement-core";

type AttendeeName = { first_name: string | null; last_name: string | null; company: string | null };

// FK hinty: questions ma kilka relacji do attendees/speakers — bez nich PostgREST zwraca PGRST201.
const QUESTION_SELECT =
  "id, session_id, attendee_id, content, status, vote_count, is_anonymous, created_at, target_speaker_id, " +
  "attendees!questions_attendee_id_fkey(first_name, last_name, company), " +
  "target_speaker:speakers!questions_target_speaker_id_fkey(first_name, last_name)";

type SpeakerName = { first_name: string | null; last_name: string | null };

type QuestionRow = {
  id: string;
  session_id: string;
  attendee_id: string;
  content: string;
  status: QuestionStatus;
  vote_count: number;
  is_anonymous: boolean;
  created_at: string;
  target_speaker_id: string | null;
  attendees: AttendeeName | null;
  target_speaker: SpeakerName | null;
};

/** „Anna Nowak” — adresat pytania do panelisty (null = do wszystkich). */
function targetName(q: QuestionRow): string | null {
  if (!q.target_speaker) return null;
  return [q.target_speaker.first_name, q.target_speaker.last_name].filter(Boolean).join(" ") || null;
}

type PollRow = {
  id: string;
  session_id: string | null;
  question: string;
  options: unknown;
  status: PollStatus;
  created_at: string;
};

export type PollView = {
  id: string;
  question: string;
  status: PollStatus;
  results: PollOptionResult[];
  total: number;
  created_at: string;
};

/**
 * strict: błąd (inny niż brak funkcji) rzuca — tylko dla migawki sali, która trafia do wspólnego cache
 * (zerowe wyniki widziałaby cała sala). Ekrany odświeżające się same (rzutnik, moderator, organizator)
 * dostają jak dawniej puste wyniki na jeden cykl — rzut wyjątku zatrzymałby ich odświeżanie.
 */
async function pollCounts(
  pollIds: string[],
  { strict = false }: { strict?: boolean } = {},
): Promise<Map<string, Record<string, number>>> {
  const map = new Map<string, Record<string, number>>();
  if (pollIds.length === 0) return map;
  const { data, error } = await createAdminClient().rpc("poll_option_counts", {
    p_poll_ids: pollIds,
  });
  if (error) {
    console.error("[engagement] poll_option_counts failed", JSON.stringify({ code: error.code }));
    // Bez funkcji (nieodświeżony schemat PostgREST) strona działa bez wyników.
    if (strict && !isMissingDbFunction(error)) throw new TransientDbError("poll counts", error.code);
    return map;
  }
  for (const row of (data ?? []) as { poll_id: string; option_id: string; votes: number }[]) {
    const counts = map.get(row.poll_id) ?? {};
    counts[row.option_id] = Number(row.votes);
    map.set(row.poll_id, counts);
  }
  return map;
}

function toPollView(poll: PollRow, counts: Record<string, number> | undefined): PollView {
  const { results, total } = pollResults(parsePollOptions(poll.options), counts ?? {});
  return { id: poll.id, question: poll.question, status: poll.status, results, total, created_at: poll.created_at };
}

// ── Uczestnik ──────────────────────────────────────────────────────────────

export type ParticipantQuestion = {
  id: string;
  content: string;
  status: Exclude<QuestionStatus, "hidden">;
  vote_count: number;
  // Bez created_at: kolejność ustala serwer (sortQuestions), a klient daty nie pokazuje — mniejszy JSON co 10 s.
  author: string | null;
  target: string | null;
  is_mine: boolean;
  has_voted: boolean;
};

export type ParticipantEngagement = {
  questions: ParticipantQuestion[];
  myQuestionCount: number;
  /** Otwarta ankieta sesji (najnowsza). Wyniki widoczne dopiero po oddaniu głosu. */
  poll: (PollView & { myOptionId: string | null }) | null;
  myFeedback: { rating: number; comment: string | null } | null;
  /** Chwila odczytu części wspólnej (pytania, liczniki, ankieta): ISO, czas serwera. */
  asOf: string;
};

type SharedQuestion = {
  id: string;
  attendee_id: string;
  content: string;
  status: QuestionStatus;
  vote_count: number;
  created_at: string;
  author: string | null;
  target: string | null;
};

/**
 * Część strony sesji wspólna dla wszystkich uczestników (bez danych „moich”), więc może być
 * w krótkim cache współdzielonym przez całą salę (src/lib/engagement-live.ts).
 * Zawiera identyfikatory autorów — nigdy nie trafia do klienta w tej postaci, tylko przez
 * buildParticipantEngagement(). Pytań ukrytych NIE ma na liście (uczestnik ich nie widzi, a zajmowałyby
 * miejsce w limicie i w cache); zostaje tylko ich liczba na autora — liczą się do limitu „moich” pytań.
 */
export type SessionSharedState = {
  asOf: string;
  questions: SharedQuestion[];
  poll: PollView | null;
  /** Liczba ukrytych pytań wg attendee_id autora (tylko do myQuestionCount). */
  hiddenByAuthor: Record<string, number>;
};

/**
 * Ile pytań sesji czytamy do list: najnowsze (PostgREST i tak tnie każdy odczyt do 1000 wierszy).
 * Przy limicie odpadają najstarsze, a nie świeże — pełna lista byłaby za ciężka dla ekranów
 * odświeżanych co kilkanaście sekund i dla wspólnego cache sali.
 */
export const SESSION_QUESTIONS_LIMIT = 1000;
/** Oczekujące pytania z największą liczbą głosów — dokładane zawsze, nawet gdy są starsze niż najnowsze. */
export const TOP_PENDING_LIMIT = 50;
/** „Teraz omawiane” — zwykle jedno; dokładane zawsze, żeby wyróżnione pytanie nie wypadło z listy. */
const SELECTED_LIMIT = 20;

/**
 * Pytania sesji do list (uczestnik, organizator, prowadzący): najnowsze SESSION_QUESTIONS_LIMIT
 * + wszystkie „teraz omawiane” + TOP_PENDING_LIMIT najpopularniejszych oczekujących, bez powtórzeń.
 * Kolejność wyniku nieistotna — wywołujący sortują przez sortQuestions(). Błąd bazy rzuca TransientDbError
 * (pusta lista wyglądałaby jak „brak pytań”).
 * `excludeHidden`: bez pytań ukrytych (widok uczestnika); organizator i prowadzący widzą wszystkie.
 */
async function readSessionQuestionRows(
  sessionId: string,
  what: string,
  { excludeHidden = false }: { excludeHidden?: boolean } = {},
): Promise<QuestionRow[]> {
  const admin = createAdminClient();
  const base = () => admin.from("questions").select(QUESTION_SELECT).eq("session_id", sessionId);
  // Omawiane i oczekujące filtrują po statusie, więc ukrytych i tak nie zawierają — wystarczy najnowsze.
  const newestBase = () => (excludeHidden ? base().neq("status", "hidden") : base());
  const [newestRes, selectedRes, topRes] = await Promise.all([
    newestBase()
      .order("created_at", { ascending: false })
      .order("id", { ascending: false })
      .limit(SESSION_QUESTIONS_LIMIT),
    base().eq("status", "selected").order("created_at", { ascending: false }).limit(SELECTED_LIMIT),
    base()
      .eq("status", "pending")
      .order("vote_count", { ascending: false })
      .order("created_at", { ascending: true })
      .limit(TOP_PENDING_LIMIT),
  ]);
  for (const r of [newestRes, selectedRes, topRes]) {
    if (r.error) {
      console.error(`[engagement] ${what} read failed`, JSON.stringify({ code: r.error.code }));
      throw new TransientDbError(what, r.error.code);
    }
  }
  const newest = ((newestRes.data ?? []) as unknown as QuestionRow[]).slice().reverse();
  return dedupeById([
    ...((selectedRes.data ?? []) as unknown as QuestionRow[]),
    ...((topRes.data ?? []) as unknown as QuestionRow[]),
    ...newest,
  ]);
}

export type QuestionCounts = {
  /** Wszystkie pytania sesji (także te spoza wczytanej listy). */
  total: number;
  pending: number;
  selected: number;
  answered: number;
  hidden: number;
};

/**
 * Dokładne liczniki pytań sesji wg statusu (count head — bez limitu 1000 wierszy). Liczniki to tylko
 * nagłówki paneli odświeżanych co kilka sekund: przy błędzie null, a wywołujący liczy je z wczytanej listy.
 */
async function readQuestionCounts(sessionId: string): Promise<QuestionCounts | null> {
  const admin = createAdminClient();
  const statuses = ["pending", "selected", "answered", "hidden"] as const;
  const res = await Promise.all(
    statuses.map((s) =>
      admin
        .from("questions")
        .select("id", { count: "exact", head: true })
        .eq("session_id", sessionId)
        .eq("status", s),
    ),
  );
  const counts = { total: 0, pending: 0, selected: 0, answered: 0, hidden: 0 };
  for (let i = 0; i < res.length; i++) {
    const r = res[i];
    if (r.error) {
      console.error("[engagement] question counts read failed", JSON.stringify({ code: r.error.code }));
      return null;
    }
    counts[statuses[i]] = r.count ?? 0;
    counts.total += r.count ?? 0;
  }
  return counts;
}

/** Liczniki z wczytanej listy — gdy dokładne zliczenie się nie udało. */
function countsFromRows(rows: { status: QuestionStatus }[]): QuestionCounts {
  const counts: QuestionCounts = { total: rows.length, pending: 0, selected: 0, answered: 0, hidden: 0 };
  for (const r of rows) counts[r.status] += 1;
  return counts;
}

/**
 * Błąd odczytu pytań, ankiety albo wyników rzuca (pusta lista albo brak ankiety w cache ukryłyby je całej
 * sali); wywołujący pokazuje „spróbuj za chwilę” i ponawia.
 * `asOf` = chwila PRZED zapytaniami: migawka zawiera wszystko, co zapisano przed nią.
 * Pytania: najnowsze SESSION_QUESTIONS_LIMIT + omawiane + najpopularniejsze oczekujące (readSessionQuestionRows),
 * więc przy bardzo dużej sesji mogą brakować tylko stare pytania z niewieloma głosami.
 */
export async function readSessionSharedState(
  sessionId: string,
  asOf: string = new Date().toISOString(),
): Promise<SessionSharedState> {
  const admin = createAdminClient();
  const [rows, hiddenRes, pollRes] = await Promise.all([
    readSessionQuestionRows(sessionId, "questions", { excludeHidden: true }),
    // Tylko id i autorzy ukrytych pytań (bez treści i joinów) — do limitu „moich” pytań uczestnika.
    admin.from("questions").select("id, attendee_id").eq("session_id", sessionId).eq("status", "hidden"),
    admin
      .from("polls")
      .select("id, session_id, question, options, status, created_at")
      .eq("session_id", sessionId)
      .eq("status", "open")
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle(),
  ]);
  if (pollRes.error) {
    console.error("[engagement] poll read failed", JSON.stringify({ code: pollRes.error.code }));
    // Nie „brak ankiety”: inaczej ankieta znika całej sali (wynik idzie do wspólnego cache).
    throw new TransientDbError("poll", pollRes.error.code);
  }
  if (hiddenRes.error) {
    console.error("[engagement] hidden questions read failed", JSON.stringify({ code: hiddenRes.error.code }));
    // Bez tego uczestnik z ukrytymi pytaniami widziałby formularz mimo wyczerpanego limitu.
    throw new TransientDbError("hidden questions", hiddenRes.error.code);
  }
  // Oba odczyty idą równolegle: pytanie ukryte między nimi bywa w obu (najpierw widoczne, potem ukryte).
  // Liczymy je raz — jako widoczne, bo jest na liście.
  const visibleIds = new Set(rows.map((q) => q.id));
  const hiddenByAuthor: Record<string, number> = {};
  for (const r of (hiddenRes.data ?? []) as { id: string; attendee_id: string }[]) {
    if (visibleIds.has(r.id)) continue;
    hiddenByAuthor[r.attendee_id] = (hiddenByAuthor[r.attendee_id] ?? 0) + 1;
  }

  const pollRow = pollRes.data as PollRow | null;
  const counts = pollRow ? await pollCounts([pollRow.id], { strict: true }) : null;

  return {
    asOf,
    questions: rows.map((q) => ({
      id: q.id,
      attendee_id: q.attendee_id,
      content: q.content,
      status: q.status,
      vote_count: q.vote_count,
      created_at: q.created_at,
      author: publicAuthorName(q.is_anonymous, q.attendees),
      target: targetName(q),
    })),
    poll: pollRow ? toPollView(pollRow, counts?.get(pollRow.id)) : null,
    hiddenByAuthor,
  };
}

/** Pytania sesji, na które zagłosował uczestnik. Błąd odczytu rzuca (pusty zbiór zgasiłby jego głosy). */
export async function readMyQuestionVotes(sessionId: string, attendeeId: string): Promise<string[]> {
  const { data, error } = await createAdminClient()
    .from("question_votes")
    .select("question_id, questions!inner(session_id)")
    .eq("attendee_id", attendeeId)
    .eq("questions.session_id" as never, sessionId);
  if (error) {
    console.error("[engagement] votes read failed", JSON.stringify({ code: error.code }));
    throw new TransientDbError("votes", error.code);
  }
  return (data ?? []).map((v) => v.question_id as string);
}

/** Odpowiedź uczestnika w ankiecie (null = jeszcze nie odpowiedział). */
export async function readMyPollAnswer(pollId: string, attendeeId: string): Promise<string | null> {
  const { data, error } = await createAdminClient()
    .from("poll_answers")
    .select("selected_option_id")
    .eq("poll_id", pollId)
    .eq("attendee_id", attendeeId)
    .maybeSingle();
  if (error) {
    console.error("[engagement] poll answer read failed", JSON.stringify({ code: error.code }));
    throw new TransientDbError("poll answer", error.code);
  }
  return (data?.selected_option_id as string | undefined) ?? null;
}

/** Widok uczestnika: część wspólna + jego głosy, odpowiedź i ocena. Ukryte pytania odpadają tutaj. */
export function buildParticipantEngagement(
  shared: SessionSharedState,
  mine: { votedQuestionIds: string[]; myOptionId: string | null; myFeedback: ParticipantEngagement["myFeedback"] },
  attendeeId: string,
): ParticipantEngagement {
  const voted = new Set(mine.votedQuestionIds);
  const questions = sortQuestions(shared.questions.filter((q) => q.status !== "hidden")).map(
    (q): ParticipantQuestion => ({
      id: q.id,
      content: q.content,
      status: q.status as ParticipantQuestion["status"],
      vote_count: q.vote_count,
      author: q.author,
      target: q.target,
      is_mine: q.attendee_id === attendeeId,
      has_voted: voted.has(q.id),
    }),
  );
  return {
    questions,
    // Ukryte przez moderację też liczą się do limitu (jak w bazie), choć ich nie pokazujemy.
    myQuestionCount:
      shared.questions.filter((q) => q.attendee_id === attendeeId && q.status !== "hidden").length +
      (shared.hiddenByAuthor?.[attendeeId] ?? 0),
    poll: shared.poll ? { ...shared.poll, myOptionId: mine.myOptionId } : null,
    myFeedback: mine.myFeedback,
    asOf: shared.asOf,
  };
}

/** „Moje” dane uczestnika na stronie sesji: głosy na pytania, odpowiedź w ankiecie, ocena sesji. */
export type MySessionState = {
  votedQuestionIds: string[];
  myOptionId: string | null;
  myFeedback: ParticipantEngagement["myFeedback"];
};

/** Ocena sesji wystawiona przez uczestnika (null = jeszcze nie ocenił). Błąd odczytu rzuca. */
async function readMyFeedback(sessionId: string, attendeeId: string): Promise<MySessionState["myFeedback"]> {
  const { data, error } = await createAdminClient()
    .from("feedback")
    .select("rating, comment")
    .eq("session_id", sessionId)
    .eq("attendee_id", attendeeId)
    .maybeSingle();
  if (error) {
    console.error("[engagement] feedback read failed", JSON.stringify({ code: error.code }));
    throw new TransientDbError("feedback", error.code);
  }
  return data ? { rating: data.rating as number, comment: (data.comment as string | null) ?? null } : null;
}

/** Brak funkcji participant_session_state (migracja niewgrana): przez chwilę nie pytamy o nią przy każdym odczycie. */
const RPC_MISSING_RETRY_MS = 60_000;
let rpcMissingUntil = 0;

/** Tylko do testów: zapomina, że funkcji SQL nie było. */
export function resetMySessionStateRpcMemo(): void {
  rpcMissingUntil = 0;
}

type MySessionStateRow = {
  voted_question_ids?: unknown;
  poll_option_id?: unknown;
  feedback?: { rating?: unknown; comment?: unknown } | null;
};

function parseMySessionState(raw: unknown): MySessionState {
  const row = (raw && typeof raw === "object" ? raw : {}) as MySessionStateRow;
  const fb = row.feedback;
  return {
    votedQuestionIds: Array.isArray(row.voted_question_ids)
      ? row.voted_question_ids.filter((id): id is string => typeof id === "string")
      : [],
    myOptionId: typeof row.poll_option_id === "string" ? row.poll_option_id : null,
    myFeedback:
      fb && typeof fb === "object" && typeof fb.rating === "number"
        ? { rating: fb.rating, comment: typeof fb.comment === "string" ? fb.comment : null }
        : null,
  };
}

/**
 * „Moje” dane uczestnika jednym wywołaniem bazy (funkcja participant_session_state). `attendeeId` WYŁĄCZNIE
 * z cookie sprawdzonego przez getCurrentAttendee() — nigdy z danych od klienta. `pollId` = otwarta ankieta
 * sesji ze wspólnego stanu sali (null = bez ankiety, bez odczytu odpowiedzi).
 * Gdy funkcji jeszcze nie ma w bazie (wdrożenie przed migracją): osobne odczyty jak dawniej
 * (`withFeedback: false` pomija wtedy ocenę — odświeżanie …/state jej nie potrzebuje).
 * Błąd bazy rzuca TransientDbError: pusta lista głosów zgasiłaby głosy uczestnika.
 */
export async function readMySessionState(
  sessionId: string,
  attendeeId: string,
  pollId: string | null,
  { withFeedback = true }: { withFeedback?: boolean } = {},
): Promise<MySessionState> {
  if (Date.now() >= rpcMissingUntil) {
    const { data, error } = await createAdminClient().rpc("participant_session_state", {
      p_session_id: sessionId,
      p_attendee_id: attendeeId,
      p_poll_id: pollId,
    });
    if (!error) return parseMySessionState(data);
    if (!isMissingDbFunction(error)) {
      console.error("[engagement] participant_session_state failed", JSON.stringify({ code: error.code }));
      throw new TransientDbError("participant session state", error.code);
    }
    rpcMissingUntil = Date.now() + RPC_MISSING_RETRY_MS;
  }
  const [votedQuestionIds, myOptionId, myFeedback] = await Promise.all([
    readMyQuestionVotes(sessionId, attendeeId),
    pollId ? readMyPollAnswer(pollId, attendeeId) : Promise.resolve(null),
    withFeedback ? readMyFeedback(sessionId, attendeeId) : Promise.resolve(null),
  ]);
  return { votedQuestionIds, myOptionId, myFeedback };
}

const NO_MINE: MySessionState = { votedQuestionIds: [], myOptionId: null, myFeedback: null };

/**
 * Widok uczestnika do renderu strony sesji. `cachedShared` = część wspólna z krótkiego cache sali
 * (getSessionLiveCached — ten sam wpis, z którego korzysta odświeżanie …/state), więc strona nie czyta
 * pytań i ankiety drugi raz. Świeży odczyt readSessionSharedState tylko wtedy, gdy cache zawiódł (null).
 * Własne pytanie autor widzi po przeładowaniu, bo askQuestion od razu wygasza wpis sali (engagement-live.ts);
 * cudze zmiany mogą być o kilka sekund starsze, jak w odświeżaniu.
 */
export async function getParticipantEngagement(
  sessionId: string,
  attendeeId: string,
  cachedShared: SessionSharedState | null = null,
): Promise<ParticipantEngagement> {
  const shared = cachedShared ?? (await readSessionSharedState(sessionId));
  // Render strony: błąd odczytu „moich” danych nie wywraca strony (jak dawniej) — pokazujemy bez nich,
  // a odświeżenie przez …/state (tam błąd = 503, nie pusta lista) uzupełni je przy najbliższej okazji.
  const mine = await readMySessionState(sessionId, attendeeId, shared.poll?.id ?? null).catch(() => NO_MINE);
  return buildParticipantEngagement(shared, mine, attendeeId);
}

// ── Organizator ────────────────────────────────────────────────────────────

export type SessionEngagementSummary = {
  session_id: string;
  questions: number;
  visible_questions: number;
  ratings: number;
  avg_rating: number | null;
  open_polls: number;
};

export async function getEventEngagementSummary(
  eventId: string,
): Promise<Map<string, SessionEngagementSummary>> {
  const { data, error } = await createAdminClient().rpc("session_engagement_summary", {
    p_event_id: eventId,
  });
  const map = new Map<string, SessionEngagementSummary>();
  if (error) {
    // Lista sesji działa bez liczników, zamiast wywracać stronę.
    console.error("[engagement] session_engagement_summary failed", JSON.stringify({ code: error.code, message: error.message }));
    return map;
  }
  for (const r of (data ?? []) as Record<string, unknown>[]) {
    map.set(r.session_id as string, {
      session_id: r.session_id as string,
      questions: Number(r.questions),
      visible_questions: Number(r.visible_questions),
      ratings: Number(r.ratings),
      avg_rating: r.avg_rating == null ? null : Number(r.avg_rating),
      open_polls: Number(r.open_polls),
    });
  }
  return map;
}

export type OrganizerQuestion = {
  id: string;
  content: string;
  status: QuestionStatus;
  vote_count: number;
  is_anonymous: boolean;
  created_at: string;
  /** Pełny autor — organizator widzi go także przy pytaniach anonimowych. */
  author: string;
  target: string | null;
};

export type OrganizerFeedback = {
  rating: number;
  comment: string | null;
  author: string;
  created_at: string;
};

export type OrganizerEngagement = {
  /** Najnowsze pytania + omawiane + najpopularniejsze oczekujące (readSessionQuestionRows). */
  questions: OrganizerQuestion[];
  /** Dokładne liczniki pytań sesji — do liczników w UI (lista `questions` bywa przycięta). */
  questionCounts: QuestionCounts;
  polls: PollView[];
  /** Najnowsze komentarze (FEEDBACK_COMMENTS_LIMIT). */
  feedback: OrganizerFeedback[];
  /** Średnia i rozkład ze WSZYSTKICH ocen sesji. */
  rating: RatingSummary;
};

/** Ile najnowszych komentarzy do ocen pokazujemy organizatorowi. */
const FEEDBACK_COMMENTS_LIMIT = 1000;

/** Wszystkie oceny sesji (keyset po id, tylko kolumna oceny) — średnia nie może wynikać z wycinka. */
async function readAllRatings(sessionId: string): Promise<number[]> {
  const admin = createAdminClient();
  const rows = await selectAllById<{ id: string; rating: number }>("feedback ratings", (after, size) => {
    let q = admin.from("feedback").select("id, rating").eq("session_id", sessionId);
    if (after != null) q = q.gt("id", after);
    return q.order("id").limit(size);
  });
  return rows.map((r) => r.rating);
}

function fullName(a: AttendeeName | null) {
  if (!a) return "—";
  const name = [a.first_name, a.last_name].filter(Boolean).join(" ") || "—";
  return a.company ? `${name} (${a.company})` : name;
}

export async function getOrganizerEngagement(sessionId: string): Promise<OrganizerEngagement> {
  const admin = createAdminClient();
  const [questionRows, questionCountsRead, ratings, pollsRes, feedbackRes] = await Promise.all([
    readSessionQuestionRows(sessionId, "organizer questions"),
    readQuestionCounts(sessionId),
    readAllRatings(sessionId),
    admin
      .from("polls")
      .select("id, session_id, question, options, status, created_at")
      .eq("session_id", sessionId)
      .order("created_at", { ascending: false }),
    // Lista do wglądu: tylko oceny z komentarzem, najnowsze. Średnia i rozkład liczone z readAllRatings.
    admin
      .from("feedback")
      .select("rating, comment, created_at, attendees!feedback_attendee_id_fkey(first_name, last_name, company)")
      .eq("session_id", sessionId)
      .not("comment", "is", null)
      .order("created_at", { ascending: false })
      .limit(FEEDBACK_COMMENTS_LIMIT),
  ]);
  for (const r of [pollsRes, feedbackRes]) {
    if (r.error) {
      console.error("[engagement] organizer read failed", JSON.stringify({ code: r.error.code }));
      throw new TransientDbError("organizer engagement", r.error.code);
    }
  }

  const pollRows = (pollsRes.data ?? []) as PollRow[];
  const counts = await pollCounts(pollRows.map((p) => p.id));
  const feedbackRows = (feedbackRes.data ?? []) as unknown as {
    rating: number;
    comment: string | null;
    created_at: string;
    attendees: AttendeeName | null;
  }[];

  return {
    questions: sortQuestions(questionRows).map((q) => ({
      id: q.id,
      content: q.content,
      status: q.status,
      vote_count: q.vote_count,
      is_anonymous: q.is_anonymous,
      created_at: q.created_at,
      author: fullName(q.attendees),
      target: targetName(q),
    })),
    questionCounts: questionCountsRead ?? countsFromRows(questionRows),
    polls: pollRows.map((p) => toPollView(p, counts.get(p.id))),
    feedback: feedbackRows.map((f) => ({
      rating: f.rating,
      comment: f.comment,
      author: fullName(f.attendees),
      created_at: f.created_at,
    })),
    rating: ratingSummary(ratings),
  };
}

// ── Rzutnik ────────────────────────────────────────────────────────────────

type ProjectorQuestion = { id: string; content: string; author: string | null; target: string | null; vote_count: number };

export type QaProjectorState = {
  sessionId: string;
  eventSlug: string;
  sessionTitle: string;
  eventName: string;
  /** Do white-label (tytuł karty bez „· Eventro”). */
  organizationId: string;
  room: string | null;
  primaryColor: string | null;
  selected: ProjectorQuestion | null;
  questions: ProjectorQuestion[];
  poll: PollView | null;
};

/** Ile oczekujących pytań mieści ekran rzutnika. */
const PROJECTOR_PENDING_LIMIT = 8;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Stan ekranu rzutnika po tokenie (publiczny, tylko do odczytu; token = dostęp, jak rzutnik Mixera).
 * Zawieszony event/organizacja albo event poza published/live → null (404).
 */
export async function getQaProjectorState(token: string): Promise<QaProjectorState | null> {
  if (!UUID.test(token)) return null;
  const admin = createAdminClient();
  const { data: session } = await admin
    .from("sessions")
    .select("id, title, room, event_id, events!inner(id, name, slug, status, primary_color, organization_id, deleted_at)")
    .eq("qa_present_token", token)
    .maybeSingle();
  if (!session) return null;

  const event = session.events as unknown as {
    id: string;
    name: string;
    slug: string;
    status: string;
    primary_color: string | null;
    organization_id: string;
    deleted_at: string | null;
  };
  if (event.deleted_at || (event.status !== "published" && event.status !== "live")) return null;

  const [eventSus, orgSus] = await Promise.all([
    admin.from("event_suspensions").select("event_id").eq("event_id", event.id).maybeSingle(),
    admin.from("organization_suspensions").select("organization_id").eq("organization_id", event.organization_id).maybeSingle(),
  ]);
  if (eventSus.data || orgSus.data) return null;

  // Rzutnik pokazuje omawiane pytanie i PROJECTOR_PENDING_LIMIT najpopularniejszych oczekujących —
  // czytamy dokładnie to (z jawnym porządkiem), a nie dowolny wycinek wszystkich pytań.
  const [selectedRes, pendingRes, pollRes] = await Promise.all([
    admin
      .from("questions")
      .select(QUESTION_SELECT)
      .eq("session_id", session.id)
      .eq("status", "selected")
      .order("created_at", { ascending: false })
      .limit(1),
    admin
      .from("questions")
      .select(QUESTION_SELECT)
      .eq("session_id", session.id)
      .eq("status", "pending")
      .order("vote_count", { ascending: false })
      .order("created_at", { ascending: true })
      .limit(PROJECTOR_PENDING_LIMIT),
    admin
      .from("polls")
      .select("id, session_id, question, options, status, created_at")
      .eq("session_id", session.id)
      .eq("status", "open")
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle(),
  ]);

  // Rzutnik odświeża się sam: przy błędzie pokazuje jak dawniej pustą listę na jeden cykl.
  for (const r of [selectedRes, pendingRes]) {
    if (r.error) console.error("[engagement] projector read failed", JSON.stringify({ code: r.error.code }));
  }
  const selectedRow = ((selectedRes.data ?? []) as unknown as QuestionRow[])[0] ?? null;
  const pendingRows = sortQuestions((pendingRes.data ?? []) as unknown as QuestionRow[]);
  const toView = (q: QuestionRow) => ({
    id: q.id,
    content: q.content,
    author: publicAuthorName(q.is_anonymous, q.attendees),
    target: targetName(q),
    vote_count: q.vote_count,
  });

  let poll: PollView | null = null;
  const pollRow = pollRes.data as PollRow | null;
  if (pollRow) {
    const counts = await pollCounts([pollRow.id]);
    poll = toPollView(pollRow, counts.get(pollRow.id));
  }

  return {
    sessionId: session.id,
    eventSlug: event.slug,
    sessionTitle: session.title,
    eventName: event.name,
    organizationId: event.organization_id,
    room: session.room,
    primaryColor: event.primary_color,
    selected: selectedRow ? toView(selectedRow) : null,
    questions: pendingRows.slice(0, PROJECTOR_PENDING_LIMIT).map(toView),
    poll,
  };
}

// ── Prowadzący (link moderatora) ───────────────────────────────────────────

export type ModeratorQuestion = {
  id: string;
  content: string;
  status: QuestionStatus;
  vote_count: number;
  created_at: string;
  /** Autor jak w widoku publicznym — przy pytaniach anonimowych null (prowadzący go nie widzi). */
  author: string | null;
  target: string | null;
};

export type ModeratorEngagement = {
  /** Najnowsze pytania + omawiane + najpopularniejsze oczekujące (readSessionQuestionRows). */
  questions: ModeratorQuestion[];
  /** Dokładne liczniki pytań sesji — do liczników w UI (lista `questions` bywa przycięta). */
  questionCounts: QuestionCounts;
  polls: PollView[];
};

/** Q&A i ankiety sesji dla prowadzącego — po walidacji tokenu i zakresu sali w wywołującym. */
export async function getModeratorSessionEngagement(sessionId: string): Promise<ModeratorEngagement> {
  const admin = createAdminClient();
  const [questionRows, questionCountsRead, pollsRes] = await Promise.all([
    readSessionQuestionRows(sessionId, "moderator questions"),
    readQuestionCounts(sessionId),
    admin
      .from("polls")
      .select("id, session_id, question, options, status, created_at")
      .eq("session_id", sessionId)
      .order("created_at", { ascending: false }),
  ]);
  if (pollsRes.error) {
    console.error("[engagement] moderator read failed", JSON.stringify({ code: pollsRes.error.code }));
    throw new TransientDbError("moderator polls", pollsRes.error.code);
  }
  const pollRows = (pollsRes.data ?? []) as PollRow[];
  const counts = await pollCounts(pollRows.map((p) => p.id));

  return {
    questions: sortQuestions(questionRows).map((q) => ({
      id: q.id,
      content: q.content,
      status: q.status,
      vote_count: q.vote_count,
      created_at: q.created_at,
      author: publicAuthorName(q.is_anonymous, q.attendees),
      target: targetName(q),
    })),
    questionCounts: questionCountsRead ?? countsFromRows(questionRows),
    polls: pollRows.map((p) => toPollView(p, counts.get(p.id))),
  };
}
