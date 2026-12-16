"use client";

import { useActionState, useCallback, useEffect, useRef, useState, useTransition, type Dispatch, type SetStateAction } from "react";
import { useRouter } from "next/navigation";
import { BarChart3, ChevronUp, MessageCircleQuestion, Star } from "lucide-react";
import type { ParticipantEngagement } from "@/lib/engagement";
import {
  FEEDBACK_COMMENT_MAX_LENGTH,
  MAX_QUESTIONS_PER_ATTENDEE,
  QUESTION_MAX_LENGTH,
} from "@/lib/engagement-core";
import {
  LIVE_REFRESH_MS,
  LIVE_REQUEST_TIMEOUT_MS,
  NO_LOCAL_CHANGES,
  PENDING_AT,
  applyLocalChanges,
  createPollSaver,
  isNewerSnapshot,
  nextRefreshDelay,
  optimisticPollResults,
  pruneLocalChanges,
  type LiveSnapshot,
  type LocalChanges,
} from "@/lib/engagement-live-core";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";
import {
  answerPoll,
  askQuestion,
  rateSession,
  setQuestionVote,
  type EngagementActionState,
} from "./actions";

const idle: EngagementActionState = { status: "idle" };

type Question = ParticipantEngagement["questions"][number];
type Poll = NonNullable<ParticipantEngagement["poll"]>;
type SetLocal = Dispatch<SetStateAction<LocalChanges>>;

/**
 * Stan sesji na żywo: migawka z serwera + własne kliknięcia uczestnika pokazane od razu.
 * Co ok. 10 s (z rozrzutem, tylko przy widocznej karcie) pobiera lekki JSON z trasy …/state
 * zamiast przeliczać całą stronę (router.refresh). Przy błędzie zostaje przy tym, co pokazuje,
 * i próbuje rzadziej (do 60 s).
 */
function useLiveEngagement(initial: LiveSnapshot, stateUrl: string, enabled: boolean) {
  const router = useRouter();
  const [server, setServer] = useState(initial);
  const [local, setLocal] = useState<LocalChanges>(NO_LOCAL_CHANGES);
  const serverRef = useRef(initial);

  const acceptSnapshot = useCallback((snapshot: LiveSnapshot) => {
    if (!isNewerSnapshot(serverRef.current, snapshot)) return;
    serverRef.current = snapshot;
    setServer(snapshot);
    setLocal((l) => pruneLocalChanges(snapshot.asOf, l));
  }, []);

  useEffect(() => {
    if (!enabled) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let controller: AbortController | null = null;
    let failures = 0;
    let lastFetch = Date.now();
    let stopped = false;
    let guardRefreshed = false;

    const schedule = () => {
      clearTimeout(timer);
      if (!stopped) timer = setTimeout(tick, nextRefreshDelay(failures, Math.random()));
    };
    const tick = async () => {
      if (controller) return; // odświeżenie w toku
      if (document.visibilityState !== "visible") return; // wznowi visibilitychange
      const current = new AbortController();
      controller = current;
      lastFetch = Date.now();
      // Zawieszone żądanie (np. zmiana Wi-Fi na LTE) nie może zatrzymać odświeżania na zawsze.
      const timeout = setTimeout(() => current.abort(), LIVE_REQUEST_TIMEOUT_MS);
      try {
        const res = await fetch(stateUrl, { cache: "no-store", signal: current.signal });
        if (res.status === 401 || res.status === 404) {
          // Wylogowany, program znów ukryty albo sesja usunięta: niech strona sprawdzi to sama
          // (ekran logowania, 404) — raz, a potem dalej rzadko pytamy.
          if (!guardRefreshed) {
            guardRefreshed = true;
            router.refresh();
          }
          throw new Error(String(res.status));
        }
        if (!res.ok) throw new Error(String(res.status));
        acceptSnapshot((await res.json()) as LiveSnapshot);
        failures = 0;
        guardRefreshed = false;
      } catch {
        if (stopped) return;
        failures += 1;
      } finally {
        clearTimeout(timeout);
        controller = null;
      }
      schedule();
    };
    const onVisibility = () => {
      if (document.visibilityState !== "visible") return;
      // Powrót do karty: od razu, jeśli dane są starsze niż interwał; inaczej zwykły rytm.
      if (Date.now() - lastFetch >= LIVE_REFRESH_MS) void tick();
      else schedule();
    };

    // Strona z pamięci przeglądarki (Wstecz) może mieć stare dane: wtedy odświeżamy od razu.
    // Porównanie z zegarem telefonu jest przybliżone — przy rozjechanym zegarze najwyżej jedno
    // dodatkowe albo o kilka sekund późniejsze odświeżenie.
    if (Date.now() - Date.parse(initial.asOf) > LIVE_REFRESH_MS) void tick();
    else schedule();
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      stopped = true;
      clearTimeout(timer);
      controller?.abort();
      document.removeEventListener("visibilitychange", onVisibility);
    };
    // initial.asOf tylko przy starcie: kolejne migawki przychodzą z odświeżania.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled, stateUrl, acceptSnapshot, router]);

  return { view: applyLocalChanges(server, local), setLocal };
}

export function SessionEngagement({
  slug,
  sessionId,
  engagement,
  stateUrl,
  canAsk,
  questionsEnabled = true,
  canRate,
  autoRefresh,
  speakers,
}: {
  slug: string;
  sessionId: string;
  engagement: ParticipantEngagement;
  /** Trasa JSON ze stanem sesji (…/agenda/{id}/state) — ścieżka zgodna z adresem, pod którym otwarto stronę. */
  stateUrl: string;
  /** Prelegenci sesji — przy ≥ 2 uczestnik może skierować pytanie do konkretnej osoby. */
  speakers: { id: string; name: string }[];
  canAsk: boolean;
  /** Organizator wyłączył pytania z sali dla tej sesji — karta pytań znika. */
  questionsEnabled?: boolean;
  canRate: boolean;
  autoRefresh: boolean;
}) {
  const { myFeedback, ...rest } = engagement;
  const { view, setLocal } = useLiveEngagement(
    { ...rest, flags: { canAsk, canRate, questionsEnabled } },
    stateUrl,
    autoRefresh,
  );
  // Z odświeżania (sesja się zaczęła → ocena, organizator wyłączył pytania), nie tylko z renderu strony.
  const { canAsk: askOpen, canRate: rateOpen, questionsEnabled: questionsOn } = view.flags;

  return (
    <div className="flex flex-col gap-5">
      {view.poll && <PollCard key={view.poll.id} slug={slug} sessionId={sessionId} poll={view.poll} setLocal={setLocal} />}
      {questionsOn && (
      <QuestionsCard
        slug={slug}
        sessionId={sessionId}
        questions={view.questions}
        setLocal={setLocal}
        speakers={speakers}
        canAsk={askOpen && view.myQuestionCount < MAX_QUESTIONS_PER_ATTENDEE}
        askClosedReason={
          !askOpen
            ? "Pytania można zadawać przed wydarzeniem i w jego trakcie."
            : view.myQuestionCount >= MAX_QUESTIONS_PER_ATTENDEE
              ? `Zadano już ${MAX_QUESTIONS_PER_ATTENDEE} pytań. To limit na jedną sesję.`
              : null
        }
      />
      )}
      {rateOpen && (
        <RatingCard slug={slug} sessionId={sessionId} myFeedback={myFeedback} />
      )}
    </div>
  );
}

// ── Ankieta ────────────────────────────────────────────────────────────────

function PollCard({
  slug,
  sessionId,
  poll,
  setLocal,
}: {
  slug: string;
  sessionId: string;
  poll: Poll;
  setLocal: SetLocal;
}) {
  const [retrying, setRetrying] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const answered = poll.myOptionId !== null;
  /** Stan sprzed pierwszego niepotwierdzonego wyboru — do cofnięcia przy błędzie ostatecznym. */
  const baseline = useRef<LocalChanges["poll"]>(null);
  const saverRef = useRef<ReturnType<typeof createPollSaver> | null>(null);
  useEffect(() => {
    const ref = saverRef;
    return () => ref.current?.stop();
  }, []);

  // Zapis odpowiedzi (createPollSaver): jedna próba naraz, ostatni wybór, chwilowe błędy (cała sala
  // odpowiada naraz) ponawiane z losowym odstępem. Uczestnik widzi swój wybór od razu i może go
  // zmieniać także w trakcie zapisu. Karta ma key = id ankiety, więc nowa ankieta = nowy zapis.
  // Wywołania zwrotne zmieniają stan przez kolejkę setLocal, więc zawsze po optymistycznym wyborze.
  function saver() {
    saverRef.current ??= createPollSaver({
      save: (optionId) => answerPoll(slug, sessionId, poll.id, optionId),
      onConfirmed: (optionId, at) =>
        setLocal((l) => {
          baseline.current = null;
          return l.poll && l.poll.pollId === poll.id && l.poll.myOptionId === optionId && l.poll.at === PENDING_AT
            ? { ...l, poll: { ...l.poll, at } }
            : l;
        }),
      onFailed: (message) => {
        // Wracamy do stanu sprzed wyboru; najbliższe odświeżenie i tak pokaże, co jest zapisane.
        let before: LocalChanges["poll"] | undefined;
        setLocal((l) => {
          // updater bywa wołany dwukrotnie (StrictMode) — stan do cofnięcia bierzemy raz
          if (before === undefined) {
            before = baseline.current;
            baseline.current = null;
          }
          return l.poll && l.poll.pollId === poll.id && l.poll.at === PENDING_AT ? { ...l, poll: before } : l;
        });
        setError(message);
      },
      onRetrying: setRetrying,
    });
    return saverRef.current;
  }

  function vote(optionId: string) {
    if (optionId === poll.myOptionId) return;
    setError(null);
    // Od razu: moja odpowiedź i wyniki z nią (także zmiana wcześniejszej, zapisanej odpowiedzi,
    // której migawka jeszcze nie zawiera).
    const next = optimisticPollResults(poll.results, poll.myOptionId, optionId);
    const optimistic = { pollId: poll.id, myOptionId: optionId, ...next, at: PENDING_AT };
    const { first } = saver().choose(optionId);
    setLocal((l) => {
      if (first) baseline.current = l.poll;
      return { ...l, poll: optimistic };
    });
  }

  return (
    <Card className="border-primary/40">
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <BarChart3 className="size-5 text-primary" />
          Ankieta
        </CardTitle>
        <CardDescription className="text-base text-foreground">{poll.question}</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-2">
        {poll.results.map((o) => {
          const mine = poll.myOptionId === o.id;
          return (
            <button
              key={o.id}
              type="button"
              onClick={() => vote(o.id)}
              aria-pressed={mine}
              className={cn(
                "relative overflow-hidden rounded-lg border px-3 py-2.5 text-left text-sm transition-colors disabled:opacity-60",
                mine ? "border-primary" : "hover:bg-accent",
              )}
            >
              {answered && (
                <span
                  aria-hidden
                  className={cn("absolute inset-y-0 left-0", mine ? "bg-primary/20" : "bg-muted")}
                  style={{ width: `${o.percent}%` }}
                />
              )}
              <span className="relative flex items-center justify-between gap-3">
                <span className={cn(mine && "font-medium")}>{o.label}</span>
                {answered && <span className="tabular-nums text-muted-foreground">{o.percent}%</span>}
              </span>
            </button>
          );
        })}
        <p className="text-xs text-muted-foreground">
          {answered
            ? `${poll.total} ${poll.total === 1 ? "głos" : "głosów"} · możesz zmienić odpowiedź, dopóki ankieta jest otwarta.`
            : "Wybierz odpowiedź, aby zobaczyć wyniki."}
        </p>
        {retrying && !error && (
          <p role="status" className="text-xs text-muted-foreground">
            Zapisuję odpowiedź… Dużo osób odpowiada naraz, to może chwilę potrwać.
          </p>
        )}
        {error && (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        )}
      </CardContent>
    </Card>
  );
}

// ── Pytania ────────────────────────────────────────────────────────────────

function QuestionsCard({
  slug,
  sessionId,
  questions,
  setLocal,
  canAsk,
  askClosedReason,
  speakers,
}: {
  slug: string;
  sessionId: string;
  questions: Question[];
  setLocal: SetLocal;
  speakers: { id: string; name: string }[];
  canAsk: boolean;
  askClosedReason: string | null;
}) {
  const formRef = useRef<HTMLFormElement>(null);
  const [length, setLength] = useState(0);
  const [state, formAction, isPending] = useActionState(
    async (prev: EngagementActionState, formData: FormData): Promise<EngagementActionState> => {
      let res: EngagementActionState;
      try {
        res = await askQuestion(slug, sessionId, prev, formData);
      } catch {
        return { status: "error", message: "Brak połączenia. Spróbuj ponownie." };
      }
      if (res.status === "success") {
        formRef.current?.reset();
        setLength(0);
        const { question, at } = res;
        // Moje pytanie od razu na liście; reszta sali zobaczy je przy najbliższym odświeżeniu.
        if (question && at) setLocal((l) => ({ ...l, asked: [...l.asked, { question, at }] }));
      }
      return res;
    },
    idle,
  );

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <MessageCircleQuestion className="size-5 text-primary" />
          Pytania do prelegenta
        </CardTitle>
        <CardDescription>Zadaj pytanie albo zagłosuj na pytania innych. Najpopularniejsze trafią na górę.</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-5">
        {canAsk ? (
          <form ref={formRef} action={formAction} className="flex flex-col gap-3">
            <Textarea
              name="content"
              required
              maxLength={QUESTION_MAX_LENGTH}
              placeholder="Twoje pytanie…"
              onChange={(e) => setLength(e.target.value.length)}
              aria-label="Treść pytania"
            />
            {speakers.length >= 2 && (
              <div className="flex flex-col gap-1.5">
                <Label htmlFor={`target-${sessionId}`}>Do kogo (opcjonalnie)</Label>
                <select
                  id={`target-${sessionId}`}
                  name="target_speaker_id"
                  defaultValue=""
                  className="flex h-9 w-full rounded-md border border-input bg-transparent px-3 py-1 text-sm shadow-sm"
                >
                  <option value="">Do wszystkich prelegentów</option>
                  {speakers.map((sp) => (
                    <option key={sp.id} value={sp.id}>
                      {sp.name}
                    </option>
                  ))}
                </select>
              </div>
            )}
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <Checkbox id={`anon-${sessionId}`} name="anonymous" />
                <Label htmlFor={`anon-${sessionId}`} className="font-normal">
                  Zadaj anonimowo
                </Label>
              </div>
              <span className="text-xs tabular-nums text-muted-foreground">
                {length}/{QUESTION_MAX_LENGTH}
              </span>
            </div>
            <Button type="submit" disabled={isPending}>
              {isPending ? "Wysyłanie…" : "Wyślij pytanie"}
            </Button>
            {state.message && (
              <p
                role={state.status === "error" ? "alert" : "status"}
                className={cn("text-sm", state.status === "error" ? "text-destructive" : "text-muted-foreground")}
              >
                {state.message}
              </p>
            )}
            <p className="text-xs text-muted-foreground">
              Przy pytaniu anonimowym inni uczestnicy nie zobaczą Twojego imienia. Organizator je widzi.
            </p>
          </form>
        ) : (
          askClosedReason && <p className="text-sm text-muted-foreground">{askClosedReason}</p>
        )}

        {questions.length === 0 ? (
          <p className="text-sm text-muted-foreground">Nie ma jeszcze pytań. Zadaj pierwsze!</p>
        ) : (
          <ul className="flex flex-col gap-2">
            {questions.map((q) => (
              <QuestionItem key={q.id} slug={slug} sessionId={sessionId} question={q} setLocal={setLocal} />
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}

function QuestionItem({
  slug,
  sessionId,
  question,
  setLocal,
}: {
  slug: string;
  sessionId: string;
  question: Question;
  setLocal: SetLocal;
}) {
  const [isPending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);

  function vote() {
    setError(null);
    const voted = !question.has_voted;
    const id = question.id;
    // Od razu: mój głos i licznik ±1; przy błędzie wracamy do stanu sprzed kliknięcia.
    const optimistic = { voted, vote_count: Math.max(0, question.vote_count + (voted ? 1 : -1)), at: PENDING_AT };
    let previous: LocalChanges["votes"][string] | undefined;
    setLocal((l) => {
      previous = l.votes[id];
      return { ...l, votes: { ...l.votes, [id]: optimistic } };
    });
    startTransition(async () => {
      let res: Awaited<ReturnType<typeof setQuestionVote>>;
      try {
        res = await setQuestionVote(slug, sessionId, id, voted);
      } catch {
        res = { status: "error", message: "Brak połączenia. Spróbuj ponownie." };
      }
      setLocal((l) => {
        if (l.votes[id] !== optimistic) return l; // nowsze kliknięcie już nadpisało
        const votes = { ...l.votes };
        if (res.status === "success") votes[id] = { voted: res.voted, vote_count: res.vote_count, at: res.at };
        else if (previous) votes[id] = previous; // wcześniejszy, zapisany głos
        else delete votes[id];
        return { ...l, votes };
      });
      if (res.status === "error") setError(res.message);
    });
  }

  return (
    <li
      className={cn(
        "flex gap-3 rounded-lg border p-3",
        question.status === "selected" && "border-primary bg-primary/5",
        question.status === "answered" && "opacity-60",
      )}
    >
      <button
        type="button"
        onClick={vote}
        disabled={isPending || question.is_mine || question.status === "answered"}
        aria-pressed={question.has_voted}
        aria-label={question.has_voted ? "Cofnij głos" : "Zagłosuj na pytanie"}
        title={question.is_mine ? "To Twoje pytanie" : undefined}
        className={cn(
          "flex h-fit w-11 shrink-0 flex-col items-center rounded-md border py-1 text-sm tabular-nums transition-colors disabled:cursor-default",
          question.has_voted ? "border-primary bg-primary text-primary-foreground" : "hover:bg-accent",
        )}
      >
        <ChevronUp className="size-4" />
        {question.vote_count}
      </button>
      <div className="flex min-w-0 flex-col gap-1">
        <p className="whitespace-pre-line break-words text-sm">{question.content}</p>
        <div className="flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
          <span>{question.author ?? "Anonim"}</span>
          {question.target && <Badge variant="indigo">→ {question.target}</Badge>}
          {question.is_mine && <Badge variant="outline">Twoje</Badge>}
          {question.status === "selected" && <Badge variant="indigo">Teraz omawiane</Badge>}
          {question.status === "answered" && <Badge variant="secondary">Odpowiedziane</Badge>}
        </div>
        {error && (
          <p role="alert" className="text-xs text-destructive">
            {error}
          </p>
        )}
      </div>
    </li>
  );
}

// ── Ocena ──────────────────────────────────────────────────────────────────

function RatingCard({
  slug,
  sessionId,
  myFeedback,
}: {
  slug: string;
  sessionId: string;
  myFeedback: ParticipantEngagement["myFeedback"];
}) {
  // Ostatnia zapisana ocena. Strona nie przelicza się po zapisie, więc pamiętamy ją tutaj: komentarz
  // po automatycznym wyczyszczeniu formularza wraca do zapisanego (inaczej kolejny zapis by go skasował),
  // a późniejszy błąd nie udaje, że oceny nie ma.
  const [saved, setSaved] = useState(myFeedback);
  const [state, formAction, isPending] = useActionState(
    async (prev: EngagementActionState, formData: FormData): Promise<EngagementActionState> => {
      let res: EngagementActionState;
      try {
        res = await rateSession(slug, sessionId, prev, formData);
      } catch {
        return { status: "error", message: "Brak połączenia. Spróbuj ponownie." };
      }
      if (res.status === "success") {
        const comment = String(formData.get("comment") ?? "").trim();
        setSaved({ rating: Number(formData.get("rating")), comment: comment || null });
      }
      return res;
    },
    idle,
  );
  const [rating, setRating] = useState(myFeedback?.rating ?? 0);
  const rated = saved !== null;

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Star className="size-5 text-primary" />
          Oceń sesję
        </CardTitle>
        <CardDescription>
          {rated ? "Dziękujemy! Możesz zmienić swoją ocenę." : "Twoja opinia pomoże organizatorowi."}
        </CardDescription>
      </CardHeader>
      <CardContent>
        <form action={formAction} className="flex flex-col gap-3">
          <input type="hidden" name="rating" value={rating || ""} />
          <div role="radiogroup" aria-label="Ocena od 1 do 5" className="flex gap-1">
            {[1, 2, 3, 4, 5].map((n) => (
              <button
                key={n}
                type="button"
                role="radio"
                aria-checked={rating === n}
                aria-label={`${n} na 5`}
                onClick={() => setRating(n)}
                className="rounded p-1"
              >
                <Star
                  className={cn(
                    "size-8 transition-colors",
                    n <= rating ? "fill-yellow-400 text-yellow-400" : "text-muted-foreground",
                  )}
                />
              </button>
            ))}
          </div>
          <Textarea
            name="comment"
            maxLength={FEEDBACK_COMMENT_MAX_LENGTH}
            defaultValue={saved?.comment ?? ""}
            placeholder="Komentarz (opcjonalnie)"
            aria-label="Komentarz do oceny"
          />
          <Button type="submit" disabled={isPending || rating === 0}>
            {isPending ? "Zapisywanie…" : rated ? "Zaktualizuj ocenę" : "Wyślij ocenę"}
          </Button>
          {state.message && (
            <p
              role={state.status === "error" ? "alert" : "status"}
              className={cn("text-sm", state.status === "error" ? "text-destructive" : "text-muted-foreground")}
            >
              {state.message}
            </p>
          )}
        </form>
      </CardContent>
    </Card>
  );
}
