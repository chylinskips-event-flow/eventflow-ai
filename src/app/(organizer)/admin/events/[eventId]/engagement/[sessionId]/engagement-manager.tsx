"use client";

import { useActionState, useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { BarChart3, ChevronUp, EyeOff, MessageCircleQuestion, Plus, Star, Trash2, X } from "lucide-react";
import type { OrganizerEngagement, PollView } from "@/lib/engagement";
import { POLL_MAX_OPTIONS, POLL_MIN_OPTIONS, type QuestionStatus } from "@/lib/engagement-core";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { EmptyList, FormCard, SectionIntro } from "@/components/admin-section";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { cn } from "@/lib/utils";
import { TabbedSections } from "@/components/tabbed-sections";
import { ENGAGEMENT_DEFAULT_TAB, engagementTabs, type EngagementTabKey } from "@/lib/organizer-tabs";
import {
  createPoll,
  deletePoll,
  setPollStatus,
  setQuestionStatus,
  type EngagementAdminState,
} from "../actions";

const REFRESH_MS = 15_000;
const idle: EngagementAdminState = { status: "idle" };

const QUESTION_STATUS_LABEL: Record<QuestionStatus, string> = {
  pending: "Na liście",
  selected: "Teraz omawiane",
  answered: "Odpowiedziane",
  hidden: "Ukryte",
};

export function EngagementManager({
  eventId,
  sessionId,
  engagement,
  initialTab,
}: {
  eventId: string;
  sessionId: string;
  engagement: OrganizerEngagement;
  /** Zakładka z `?tab=` (resolveTabKey na serwerze). */
  initialTab: EngagementTabKey;
}) {
  const router = useRouter();
  useEffect(() => {
    const id = setInterval(() => {
      if (document.visibilityState === "visible") router.refresh();
    }, REFRESH_MS);
    return () => clearInterval(id);
  }, [router]);

  return (
    <TabbedSections
      tabs={engagementTabs({
        visibleQuestions: engagement.questionCounts.total - engagement.questionCounts.hidden,
      })}
      initialTab={initialTab}
      defaultTab={ENGAGEMENT_DEFAULT_TAB}
      idPrefix="engagement"
      ariaLabel="Sekcje Q&A i ankiet"
      panels={{
        ankiety: <PollsSection eventId={eventId} sessionId={sessionId} polls={engagement.polls} />,
        pytania: (
          <QuestionsSection eventId={eventId} questions={engagement.questions} counts={engagement.questionCounts} />
        ),
        oceny: <RatingsSection engagement={engagement} />,
      }}
    />
  );
}

function useAdminAction() {
  const [isPending, startTransition] = useTransition();
  const run = (fn: () => Promise<EngagementAdminState>) =>
    startTransition(async () => {
      const res = await fn();
      if (res.status === "error") toast.error(res.message ?? "Coś poszło nie tak.");
    });
  return { isPending, run };
}

// ── Ankiety ────────────────────────────────────────────────────────────────

function PollsSection({
  eventId,
  sessionId,
  polls,
}: {
  eventId: string;
  sessionId: string;
  polls: PollView[];
}) {
  return (
    <div className="flex flex-col gap-4">
      <SectionIntro>
        Otwarta ankieta pojawia się uczestnikom na stronie sesji i na ekranie rzutnika. Naraz
        może być otwarta jedna.
      </SectionIntro>
      <NewPollForm eventId={eventId} sessionId={sessionId} />
      {polls.length === 0 ? (
        <EmptyList
          icon={BarChart3}
          title="Brak ankiet."
          text="Przygotuj ankietę wcześniej i otwórz ją w trakcie sesji. Wyniki widać na żywo."
        />
      ) : (
        <ul className="flex flex-col gap-3">
          {polls.map((p) => (
            <PollItem key={p.id} eventId={eventId} poll={p} />
          ))}
        </ul>
      )}
    </div>
  );
}

function NewPollForm({ eventId, sessionId }: { eventId: string; sessionId: string }) {
  const formRef = useRef<HTMLFormElement>(null);
  const [optionCount, setOptionCount] = useState(POLL_MIN_OPTIONS);
  const [formKey, setFormKey] = useState(0);
  const [state, formAction, isPending] = useActionState(
    async (prev: EngagementAdminState, formData: FormData) => {
      const res = await createPoll(eventId, sessionId, prev, formData);
      if (res.status === "success") {
        setOptionCount(POLL_MIN_OPTIONS);
        setFormKey((k) => k + 1);
      }
      return res;
    },
    idle,
  );

  return (
    <FormCard title="Nowa ankieta">
    <form key={formKey} ref={formRef} action={formAction} className="flex flex-col gap-3">
      <div className="flex flex-col gap-2">
        <Label htmlFor="poll-question">Pytanie</Label>
        <Input id="poll-question" name="question" required maxLength={300} placeholder="Np. Z jakiego narzędzia korzystasz najczęściej?" />
      </div>
      <div className="flex flex-col gap-2">
        {Array.from({ length: optionCount }, (_, i) => (
          <div key={i} className="flex items-center gap-2">
            <span
              aria-hidden="true"
              className="flex size-6 shrink-0 items-center justify-center rounded-full bg-muted text-xs font-medium text-muted-foreground"
            >
              {String.fromCharCode(65 + i)}
            </span>
            <Input name="option" maxLength={120} placeholder={`Odpowiedź ${i + 1}`} required={i < POLL_MIN_OPTIONS} aria-label={`Odpowiedź ${i + 1}`} />
            {i >= POLL_MIN_OPTIONS && i === optionCount - 1 && (
              <Button type="button" variant="ghost" size="icon" aria-label="Usuń odpowiedź" onClick={() => setOptionCount((n) => n - 1)}>
                <X className="size-4" />
              </Button>
            )}
          </div>
        ))}
        {optionCount < POLL_MAX_OPTIONS && (
          <Button type="button" variant="ghost" size="sm" className="ml-6 w-fit text-muted-foreground" onClick={() => setOptionCount((n) => n + 1)}>
            <Plus className="size-4" />
            Dodaj odpowiedź
          </Button>
        )}
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit" disabled={isPending}>
          {isPending ? "Tworzenie…" : "Utwórz ankietę"}
        </Button>
        {state.message && (
          <p className={cn("text-sm", state.status === "error" ? "text-destructive" : "text-muted-foreground")}>
            {state.message}
          </p>
        )}
      </div>
    </form>
    </FormCard>
  );
}

const POLL_STATUS_LABEL = { draft: "Szkic", open: "Otwarta", closed: "Zamknięta" } as const;

function PollItem({ eventId, poll }: { eventId: string; poll: PollView }) {
  const { isPending, run } = useAdminAction();
  return (
    <li
      className={cn(
        "flex flex-col gap-3 rounded-2xl border bg-card p-4 shadow-xs sm:p-5",
        poll.status === "open" && "border-emerald-300 ring-1 ring-emerald-200 dark:border-emerald-800 dark:ring-emerald-900",
      )}
    >
      <div className="flex items-start justify-between gap-3">
        <p className="min-w-0 font-semibold leading-snug">{poll.question}</p>
        <span
          className={cn(
            "inline-flex shrink-0 items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-medium",
            poll.status === "open"
              ? "bg-emerald-100 text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-300"
              : "bg-muted text-muted-foreground",
          )}
        >
          {poll.status === "open" && <span className="size-1.5 animate-pulse rounded-full bg-emerald-500" aria-hidden="true" />}
          {POLL_STATUS_LABEL[poll.status]}
        </span>
      </div>
      <ul className="flex flex-col gap-1.5">
        {poll.results.map((o) => {
          const leading = poll.total > 0 && o.votes === Math.max(...poll.results.map((r) => r.votes));
          return (
            <li key={o.id} className="relative overflow-hidden rounded-lg bg-muted/50 px-3 py-2 text-sm">
              <span
                aria-hidden
                className={cn("absolute inset-y-0 left-0 rounded-lg", leading ? "bg-primary/25" : "bg-primary/10")}
                style={{ width: `${o.percent}%` }}
              />
              <span className="relative flex justify-between gap-3">
                <span className={cn(leading && "font-medium")}>{o.label}</span>
                <span className="tabular-nums text-muted-foreground">
                  {o.votes} · {o.percent}%
                </span>
              </span>
            </li>
          );
        })}
      </ul>
      <div className="flex flex-wrap items-center gap-2 border-t pt-3">
        <span className="mr-auto text-xs text-muted-foreground tabular-nums">{poll.total} głosów</span>
        {poll.status !== "open" && (
          <Button size="sm" disabled={isPending} onClick={() => run(() => setPollStatus(eventId, poll.id, "open"))}>
            {poll.status === "closed" ? "Otwórz ponownie" : "Otwórz"}
          </Button>
        )}
        {poll.status === "open" && (
          <Button size="sm" variant="outline" disabled={isPending} onClick={() => run(() => setPollStatus(eventId, poll.id, "closed"))}>
            Zamknij
          </Button>
        )}
        <Button
          size="icon"
          variant="ghost"
          disabled={isPending}
          aria-label="Usuń ankietę"
          className="size-8 text-muted-foreground hover:text-destructive"
          onClick={() => {
            if (window.confirm("Usunąć ankietę razem z głosami?")) run(() => deletePoll(eventId, poll.id));
          }}
        >
          <Trash2 className="size-4" />
        </Button>
      </div>
    </li>
  );
}

// ── Pytania ────────────────────────────────────────────────────────────────

function QuestionsSection({
  eventId,
  questions,
  counts,
}: {
  eventId: string;
  questions: OrganizerEngagement["questions"];
  counts: OrganizerEngagement["questionCounts"];
}) {
  // Liczniki z dokładnych zliczeń w bazie — lista przy bardzo dużej sesji bywa przycięta.
  const visible = counts.total - counts.hidden;
  const { selected, answered } = counts;
  return (
    <div className="flex flex-col gap-4">
      <SectionIntro>
        Nowe pytania są od razu widoczne dla uczestników. „Teraz omawiane” wyróżnia pytanie na
        ekranie rzutnika. Autora pytań anonimowych widzisz tylko Ty.
      </SectionIntro>
      {questions.length === 0 ? (
        <EmptyList
          icon={MessageCircleQuestion}
          title="Brak pytań."
          text="Uczestnicy zadają pytania na stronie sesji. Lista odświeża się sama co kilkanaście sekund."
        />
      ) : (
        <>
          <p className="text-xs text-muted-foreground">
            {visible} widocznych · {selected > 0 ? `${selected} omawiane · ` : ""}
            {answered} odpowiedzianych
            {counts.total > questions.length &&
              ` · pokazano ${questions.length} z ${counts.total} (najnowsze, omawiane i najpopularniejsze)`}
          </p>
          <ul className="flex flex-col gap-2">
            {questions.map((q) => (
              <QuestionRow key={q.id} eventId={eventId} question={q} />
            ))}
          </ul>
        </>
      )}
    </div>
  );
}

function QuestionRow({
  eventId,
  question,
}: {
  eventId: string;
  question: OrganizerEngagement["questions"][number];
}) {
  const { isPending, run } = useAdminAction();
  const set = (status: QuestionStatus) => run(() => setQuestionStatus(eventId, question.id, status));
  const hidden = question.status === "hidden";

  return (
    <li
      className={cn(
        "flex flex-col gap-3 rounded-2xl border bg-card p-3 shadow-xs sm:flex-row sm:items-start sm:p-4",
        question.status === "selected" && "border-primary bg-primary/5 ring-1 ring-primary/30",
        question.status === "answered" && "bg-muted/30",
        hidden && "opacity-50",
      )}
    >
      <div
        className="flex w-fit shrink-0 items-center gap-1 rounded-xl bg-muted px-2 py-1 text-sm font-semibold tabular-nums sm:w-12 sm:flex-col sm:gap-0 sm:py-1.5"
        title="Głosy uczestników"
      >
        <ChevronUp className="size-4 text-muted-foreground" aria-hidden="true" />
        {question.vote_count}
      </div>
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <p className="whitespace-pre-line break-words text-sm font-medium">{question.content}</p>
        <div className="flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
          <span>{question.author}</span>
          {question.target && <Badge variant="indigo">→ {question.target}</Badge>}
          {question.is_anonymous && <Badge variant="outline">anonimowo</Badge>}
          {question.status !== "pending" && (
            <Badge variant={question.status === "selected" ? "indigo" : "secondary"}>
              {QUESTION_STATUS_LABEL[question.status]}
            </Badge>
          )}
        </div>
      </div>
      <div className="flex shrink-0 flex-wrap gap-1">
        {!hidden && question.status !== "selected" && question.status !== "answered" && (
          <Button size="sm" variant="outline" disabled={isPending} onClick={() => set("selected")}>
            Teraz omawiane
          </Button>
        )}
        {!hidden && question.status !== "answered" && (
          <Button size="sm" variant="outline" disabled={isPending} onClick={() => set("answered")}>
            Odpowiedziane
          </Button>
        )}
        {question.status === "answered" && (
          <Button size="sm" variant="ghost" disabled={isPending} onClick={() => set("pending")}>
            Przywróć
          </Button>
        )}
        {hidden ? (
          <Button size="sm" variant="ghost" disabled={isPending} onClick={() => set("pending")}>
            Pokaż
          </Button>
        ) : (
          <Button
            size="sm"
            variant="ghost"
            disabled={isPending}
            aria-label="Ukryj pytanie"
            title="Ukryj pytanie"
            className="text-muted-foreground"
            onClick={() => set("hidden")}
          >
            <EyeOff className="size-4" />
          </Button>
        )}
      </div>
    </li>
  );
}

// ── Oceny ──────────────────────────────────────────────────────────────────

function RatingsSection({ engagement }: { engagement: OrganizerEngagement }) {
  const { rating, feedback } = engagement;
  const max = Math.max(1, ...rating.distribution);
  const comments = feedback.filter((f) => f.comment);

  return (
    <div className="flex flex-col gap-4">
      <SectionIntro>Uczestnicy mogą ocenić sesję po jej rozpoczęciu.</SectionIntro>
      {rating.count === 0 ? (
        <EmptyList
          icon={Star}
          title="Brak ocen."
          text="Ocena i komentarz pojawią się tu, gdy uczestnicy ocenią sesję na jej stronie."
        />
      ) : (
        <div className="flex flex-col gap-5 rounded-2xl border bg-card p-4 shadow-xs sm:flex-row sm:items-center sm:gap-8 sm:p-6">
          <div className="flex items-center gap-3 sm:flex-col sm:gap-1">
            <span className="text-5xl font-bold tabular-nums tracking-tight">{rating.average?.toFixed(1)}</span>
            <div className="flex flex-col sm:items-center">
              <span className="flex gap-0.5" aria-hidden="true">
                {[1, 2, 3, 4, 5].map((n) => (
                  <Star
                    key={n}
                    className={cn(
                      "size-4",
                      n <= Math.round(rating.average ?? 0) ? "fill-yellow-400 text-yellow-400" : "text-muted-foreground/40",
                    )}
                  />
                ))}
              </span>
              <span className="text-xs text-muted-foreground">{rating.count} ocen</span>
            </div>
          </div>
          <ul className="flex min-w-48 flex-1 flex-col gap-1.5">
            {[5, 4, 3, 2, 1].map((n) => (
              <li key={n} className="flex items-center gap-2 text-xs">
                <span className="inline-flex w-6 items-center gap-0.5 tabular-nums">
                  {n}
                  <Star className="size-3 fill-yellow-400 text-yellow-400" />
                </span>
                <span className="h-2.5 flex-1 overflow-hidden rounded-full bg-muted">
                  <span
                    className="block h-full rounded-full bg-yellow-400"
                    style={{ width: `${(rating.distribution[n - 1] / max) * 100}%` }}
                  />
                </span>
                <span className="w-6 text-right tabular-nums text-muted-foreground">{rating.distribution[n - 1]}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
      {comments.length > 0 && (
        <div className="flex flex-col gap-2">
          <h2 className="px-1 text-sm font-semibold">Komentarze ({comments.length})</h2>
          <ul className="flex flex-col gap-2">
            {comments.map((f, i) => (
              <li key={i} className="rounded-2xl border bg-card p-3 text-sm shadow-xs sm:p-4">
                <div className="mb-1.5 flex items-center gap-2 text-xs text-muted-foreground">
                  <span className="inline-flex items-center gap-0.5 rounded-full bg-yellow-100 px-1.5 py-0.5 font-medium text-yellow-800 dark:bg-yellow-900/40 dark:text-yellow-300">
                    {f.rating}
                    <Star className="size-3 fill-yellow-400 text-yellow-400" />
                  </span>
                  <span>{f.author}</span>
                </div>
                <p className="whitespace-pre-line break-words">{f.comment}</p>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
