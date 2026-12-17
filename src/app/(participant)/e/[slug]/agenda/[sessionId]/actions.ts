"use server";

import { after } from "next/server";
import { getCurrentAttendee } from "@/lib/attendee-session";
import type { Attendee } from "@/lib/attendees";
import {
  getSessionLiveCached,
  invalidateSessionLive,
  readSessionAccess,
  type SessionAccess,
} from "@/lib/engagement-live";
import type { ParticipantQuestion } from "@/lib/engagement";
import { createAdminClient } from "@/lib/supabase/admin";
import {
  FEEDBACK_COMMENT_MAX_LENGTH,
  MAX_QUESTIONS_PER_ATTENDEE,
  canAskQuestions,
  canRateSession,
  parsePollOptions,
  publicAuthorName,
  validateQuestionContent,
} from "@/lib/engagement-core";

// Akcje NIE przeliczają strony (bez revalidatePath): zwracają nowy stan, a klient pokazuje go od razu.
// Pozostali uczestnicy zobaczą zmianę przy najbliższym odświeżeniu (trasa …/state, co ok. 10 s).
// Wyjątek: nowe pytanie wygasza wspólny cache sali (po odpowiedzi, przez after) — przeładowana strona
// pokazuje je autorowi. Głosy i odpowiedzi w ankiecie cache nie ruszają (klika cała sala naraz).
// `at` = chwila po zapisie (czas serwera); klient trzyma swój stan, dopóki nie dostanie nowszej migawki.

export type EngagementActionState = {
  status: "idle" | "success" | "error";
  message?: string;
  /** askQuestion: nowe pytanie do pokazania od razu na liście. */
  question?: ParticipantQuestion;
  at?: string;
};

export type VoteResult =
  | { status: "success"; voted: boolean; vote_count: number; at: string }
  | { status: "error"; message: string };

/** `retryable`: chwilowy błąd (baza, sieć) — klient sam ponawia zapis; bez niego błąd jest ostateczny. */
export type PollAnswerResult =
  | { status: "success"; at: string }
  | { status: "error"; message: string; retryable?: boolean };

const SESSION_EXPIRED = "Sesja wygasła. Zeskanuj swój kod QR ponownie, aby się zalogować.";
const UNAVAILABLE = "Ta funkcja nie jest dostępna dla tego wydarzenia.";
const TRY_AGAIN = "Nie udało się połączyć. Spróbuj ponownie za chwilę.";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Kontekst akcji: uczestnik WYŁĄCZNIE z cookie (nigdy z parametru), sesja musi należeć
 * do eventu uczestnika, a organizator musi mieć funkcję live_qa w planie.
 * Wydarzenie i sesja domyślnie świeżo (zapis musi widzieć aktualne ustawienia organizatora);
 * błąd bazy ≠ „sesja wygasła”.
 * `cachedAccess` (głos na pytanie — klika cała sala): dostęp z cache sali, jak w answerPoll, równolegle
 * z cookie; świeży odczyt tylko wtedy, gdy cache mówi „nie ma sesji”, „bez live_qa” albo „pytania
 * wyłączone” (np. organizator właśnie je włączył) albo gdy odczyt cache się nie udał (chwilowy błąd —
 * głos idzie wtedy przez świeży odczyt, zamiast przepaść). Odwrotna zmiana (wyłączenie pytań, odebranie
 * live_qa) działa z opóźnieniem cache: LIVE_TTL_S plus odświeżanie wpisu w tle (stale-while-revalidate —
 * pierwsze żądanie po TTL dostaje jeszcze stary wpis), czyli kilka sekund, dopóki sala odpytuje …/state.
 */
async function participantContext(
  slug: string,
  sessionId: string,
  { cachedAccess = false }: { cachedAccess?: boolean } = {},
): Promise<
  | { error: string }
  | { attendee: Attendee; event: SessionAccess["event"]; session: SessionAccess["session"] }
> {
  if (!UUID.test(sessionId)) return { error: "Sesja nie istnieje." };
  let attendee: Attendee | null;
  let access: SessionAccess | null;
  try {
    if (cachedAccess) {
      const [current, live] = await Promise.all([
        getCurrentAttendee(slug),
        // Chwilowy błąd odczytu wspólnego cache to nie powód, żeby głos przepadł — wtedy świeży odczyt niżej.
        getSessionLiveCached(slug, sessionId).catch(() => null),
      ]);
      attendee = current;
      access = live?.access ?? null; // null także po błędzie cache → świeży odczyt
      if (attendee && (!access || !access.liveQa || !access.session.questions_enabled)) {
        access = await readSessionAccess(slug, sessionId);
      }
    } else {
      [attendee, access] = await Promise.all([getCurrentAttendee(slug), readSessionAccess(slug, sessionId)]);
    }
  } catch {
    return { error: TRY_AGAIN };
  }
  if (!attendee) return { error: SESSION_EXPIRED };
  // Nie ma wydarzenia o tym adresie, sesji albo program czeka na premierę.
  if (!access) return { error: "Sesja nie istnieje." };
  if (access.event.id !== attendee.event_id) return { error: SESSION_EXPIRED };
  if (!access.liveQa) return { error: UNAVAILABLE };
  return { attendee, event: access.event, session: access.session };
}

const QUESTION_LIMIT_MESSAGE = `Możesz zadać najwyżej ${MAX_QUESTIONS_PER_ATTENDEE} pytań do jednej sesji.`;

/** Błąd wyzwalacza enforce_question_limit (limit pytań przekroczony przy równoczesnych wysłaniach). */
function isQuestionLimitError(error: { code?: string; message?: string }): boolean {
  return error.code === "P0001" && (error.message ?? "").includes("question_limit_reached");
}

export async function askQuestion(
  slug: string,
  sessionId: string,
  _prev: EngagementActionState,
  formData: FormData,
): Promise<EngagementActionState> {
  const ctx = await participantContext(slug, sessionId);
  if ("error" in ctx) return { status: "error", message: ctx.error };
  if (!ctx.session.questions_enabled) {
    return { status: "error", message: "Pytania do tej sesji są wyłączone." };
  }
  if (!canAskQuestions(ctx.event.status)) {
    return { status: "error", message: "Pytania można zadawać przed wydarzeniem i w jego trakcie." };
  }

  const validated = validateQuestionContent(formData.get("content"));
  if (!validated.ok) return { status: "error", message: validated.error };

  // Adresat pytania (panel): tylko prelegent przypisany do TEJ sesji.
  const rawTarget = formData.get("target_speaker_id");
  const targetSpeakerId = typeof rawTarget === "string" && rawTarget ? rawTarget : null;
  const target = targetSpeakerId ? ctx.session.speakers.find((sp) => sp.id === targetSpeakerId) : null;
  if (targetSpeakerId && !target) {
    return { status: "error", message: "Wybrany prelegent nie występuje w tej sesji." };
  }

  const admin = createAdminClient();
  const { count, error: countError } = await admin
    .from("questions")
    .select("id", { count: "exact", head: true })
    .eq("session_id", sessionId)
    .eq("attendee_id", ctx.attendee.id);
  if (countError) return { status: "error", message: TRY_AGAIN };
  // Szybka odpowiedź bez zapisu; limit przy równoczesnych wysłaniach pilnuje wyzwalacz w bazie
  // (enforce_question_limit, ten sam limit).
  if ((count ?? 0) >= MAX_QUESTIONS_PER_ATTENDEE) return { status: "error", message: QUESTION_LIMIT_MESSAGE };

  const isAnonymous = formData.get("anonymous") === "on";
  const { data: created, error } = await admin
    .from("questions")
    .insert({
      session_id: sessionId,
      attendee_id: ctx.attendee.id,
      content: validated.content,
      is_anonymous: isAnonymous,
      target_speaker_id: targetSpeakerId,
    })
    .select("id, status, vote_count")
    .single();
  if (error || !created) {
    if (error && isQuestionLimitError(error)) return { status: "error", message: QUESTION_LIMIT_MESSAGE };
    console.error("[qa] question insert failed:", error?.code ?? "");
    return { status: "error", message: "Nie udało się wysłać pytania. Spróbuj ponownie." };
  }

  // Strona sesji bierze pytania ze wspólnego cache sali — autor po przeładowaniu musi widzieć swoje pytanie,
  // więc wpis sali wygasa od razu. W after(), czyli tuż po wysłaniu odpowiedzi: updateTag wprost w akcji
  // kazałby Next.js przeliczyć w odpowiedzi akcji całą stronę (pełny render przy każdym pytaniu).
  after(() => invalidateSessionLive(sessionId));

  return {
    status: "success",
    message: "Pytanie wysłane.",
    at: new Date().toISOString(),
    question: {
      id: created.id,
      content: validated.content,
      status: created.status === "hidden" ? "pending" : created.status,
      vote_count: created.vote_count ?? 0,
      author: publicAuthorName(isAnonymous, ctx.attendee),
      target: target?.name || null,
      is_mine: true,
      has_voted: false,
    },
  };
}

/**
 * Głos na pytanie według intencji (`voted`), a nie przełącznik stanu w bazie: powtórzone
 * albo spóźnione kliknięcie „zagłosuj” nie cofa głosu. Zwraca nowy licznik.
 */
export async function setQuestionVote(
  slug: string,
  sessionId: string,
  questionId: string,
  voted: boolean,
): Promise<VoteResult> {
  if (!UUID.test(questionId)) return { status: "error", message: "Pytanie nie istnieje." };
  const ctx = await participantContext(slug, sessionId, { cachedAccess: true });
  if ("error" in ctx) return { status: "error", message: ctx.error };
  if (!ctx.session.questions_enabled) {
    return { status: "error", message: "Pytania do tej sesji są wyłączone." };
  }

  const admin = createAdminClient();
  const { data: question, error: readError } = await admin
    .from("questions")
    .select("id, attendee_id, status, vote_count")
    .eq("id", questionId)
    .eq("session_id", sessionId)
    .maybeSingle();
  if (readError) return { status: "error", message: TRY_AGAIN };
  if (!question || question.status === "hidden") {
    return { status: "error", message: "Pytanie nie istnieje." };
  }
  if (question.attendee_id === ctx.attendee.id) {
    return { status: "error", message: "Nie możesz głosować na własne pytanie." };
  }
  if (question.status === "answered") {
    return { status: "error", message: "To pytanie ma już odpowiedź." };
  }

  // Zapis zwraca wiersz tylko wtedy, gdy coś się zmieniło (brak = głos już był / już go nie było).
  const { data: changed, error } = voted
    ? await admin
        .from("question_votes")
        .upsert(
          { question_id: questionId, attendee_id: ctx.attendee.id },
          { onConflict: "question_id,attendee_id", ignoreDuplicates: true },
        )
        .select("question_id")
    : await admin
        .from("question_votes")
        .delete()
        .eq("question_id", questionId)
        .eq("attendee_id", ctx.attendee.id)
        .select("question_id");
  if (error) return { status: "error", message: "Nie udało się zapisać głosu." };

  // Licznik z odczytu przed zapisem ± moja zmiana (wyzwalacz w bazie liczy dokładnie; inni
  // mogli zagłosować w międzyczasie — to wyrówna najbliższe odświeżenie).
  const delta = (changed?.length ?? 0) > 0 ? (voted ? 1 : -1) : 0;
  return {
    status: "success",
    voted,
    vote_count: Math.max(0, (question.vote_count ?? 0) + delta),
    at: new Date().toISOString(),
  };
}

const POLL_CLOSED = "Ankieta jest już zamknięta.";
const POLL_INVALID_OPTION = "Nieprawidłowa odpowiedź.";
const POLL_SAVE_FAILED = "Nie udało się zapisać odpowiedzi. Spróbuj ponownie.";

/** Funkcji answer_poll nie ma jeszcze w bazie (migracja nie wgrana) — wtedy stara ścieżka. */
function isMissingFunction(error: { code?: string }): boolean {
  return error.code === "PGRST202" || error.code === "42883";
}

/**
 * Odpowiedź w ankiecie. Cała sala odpowiada zwykle w tej samej chwili, więc ścieżka ma jak najmniej
 * zapytań: uczestnik z cookie (świeżo) i wspólny dostęp do sesji (cache sali, ten sam co odświeżanie)
 * równolegle, potem JEDNO wywołanie answer_poll, które świeżo sprawdza wydarzenie, sesję, uczestnika,
 * otwartą ankietę i opcję, i zapisuje odpowiedź. Plan (live_qa) z cache może być o kilka sekund starszy;
 * gdy cache mówi „nie ma” albo „bez live_qa”, sprawdzamy świeżo (np. sesja dodana przed chwilą).
 * `clientSeq` (rośnie z każdym wyborem na telefonie): baza nie nadpisze nowszej odpowiedzi starszą,
 * np. spóźnionym żądaniem sprzed zerwanego połączenia, które telefon już ponowił.
 */
export async function answerPoll(
  slug: string,
  sessionId: string,
  pollId: string,
  optionId: string,
  clientSeq?: number,
): Promise<PollAnswerResult> {
  if (!UUID.test(pollId)) return { status: "error", message: POLL_CLOSED };
  if (!UUID.test(sessionId)) return { status: "error", message: "Sesja nie istnieje." };
  if (typeof optionId !== "string" || optionId.length === 0 || optionId.length > 200) {
    return { status: "error", message: POLL_INVALID_OPTION };
  }

  let attendee: Attendee | null;
  let access: SessionAccess | null;
  try {
    const [current, live] = await Promise.all([getCurrentAttendee(slug), getSessionLiveCached(slug, sessionId)]);
    attendee = current;
    access = live.access;
    if (attendee && (!access || !access.liveQa)) access = await readSessionAccess(slug, sessionId);
  } catch {
    return { status: "error", message: TRY_AGAIN, retryable: true };
  }
  if (!attendee) return { status: "error", message: SESSION_EXPIRED };
  if (!access) return { status: "error", message: "Sesja nie istnieje." };
  if (access.event.id !== attendee.event_id) return { status: "error", message: SESSION_EXPIRED };
  if (!access.liveQa) return { status: "error", message: UNAVAILABLE };

  const { data, error } = await createAdminClient().rpc("answer_poll", {
    p_attendee_id: attendee.id,
    p_event_id: access.event.id,
    p_session_id: sessionId,
    p_poll_id: pollId,
    p_option_id: optionId,
    p_client_seq: Number.isSafeInteger(clientSeq) && (clientSeq as number) > 0 ? clientSeq : null,
  });
  if (error) {
    if (isMissingFunction(error)) return answerPollStepByStep(slug, sessionId, pollId, optionId);
    return { status: "error", message: POLL_SAVE_FAILED, retryable: true };
  }
  switch (data) {
    case "ok":
      return { status: "success", at: new Date().toISOString() };
    case "closed":
      return { status: "error", message: POLL_CLOSED };
    case "invalid_option":
      return { status: "error", message: POLL_INVALID_OPTION };
    case "not_found":
      return { status: "error", message: "Sesja nie istnieje." };
    default:
      return { status: "error", message: POLL_SAVE_FAILED, retryable: true };
  }
}

/** Dawna ścieżka (zapytania po kolei) — tylko gdy w bazie nie ma jeszcze funkcji answer_poll. */
async function answerPollStepByStep(
  slug: string,
  sessionId: string,
  pollId: string,
  optionId: string,
): Promise<PollAnswerResult> {
  const ctx = await participantContext(slug, sessionId);
  if ("error" in ctx) return { status: "error", message: ctx.error, retryable: ctx.error === TRY_AGAIN };

  const admin = createAdminClient();
  const { data: poll, error: readError } = await admin
    .from("polls")
    .select("id, status, options")
    .eq("id", pollId)
    .eq("session_id", sessionId)
    .eq("event_id", ctx.event.id)
    .maybeSingle();
  if (readError) return { status: "error", message: TRY_AGAIN, retryable: true };
  if (!poll || poll.status !== "open") return { status: "error", message: POLL_CLOSED };
  if (!parsePollOptions(poll.options).some((o) => o.id === optionId)) {
    return { status: "error", message: POLL_INVALID_OPTION };
  }

  // Zmiana zdania dozwolona, dopóki ankieta jest otwarta.
  const { error } = await admin
    .from("poll_answers")
    .upsert(
      { poll_id: pollId, attendee_id: ctx.attendee.id, selected_option_id: optionId },
      { onConflict: "poll_id,attendee_id" },
    );
  if (error) return { status: "error", message: POLL_SAVE_FAILED, retryable: true };

  return { status: "success", at: new Date().toISOString() };
}

export async function rateSession(
  slug: string,
  sessionId: string,
  _prev: EngagementActionState,
  formData: FormData,
): Promise<EngagementActionState> {
  const ctx = await participantContext(slug, sessionId);
  if ("error" in ctx) return { status: "error", message: ctx.error };
  if (!canRateSession(ctx.session, ctx.event.status, new Date())) {
    return { status: "error", message: "Sesję można ocenić po jej rozpoczęciu." };
  }

  const rating = Number(formData.get("rating"));
  if (!Number.isInteger(rating) || rating < 1 || rating > 5) {
    return { status: "error", message: "Wybierz ocenę od 1 do 5." };
  }
  const rawComment = formData.get("comment");
  const comment = typeof rawComment === "string" ? rawComment.trim() : "";
  if (comment.length > FEEDBACK_COMMENT_MAX_LENGTH) {
    return { status: "error", message: `Komentarz może mieć najwyżej ${FEEDBACK_COMMENT_MAX_LENGTH} znaków.` };
  }

  const { error } = await createAdminClient()
    .from("feedback")
    .upsert(
      { session_id: sessionId, attendee_id: ctx.attendee.id, rating, comment: comment || null },
      { onConflict: "session_id,attendee_id" },
    );
  if (error) return { status: "error", message: "Nie udało się zapisać oceny." };

  return { status: "success", message: "Dziękujemy za ocenę!" };
}
