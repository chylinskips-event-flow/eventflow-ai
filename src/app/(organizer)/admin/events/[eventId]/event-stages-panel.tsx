"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowRight, Check, ChevronDown, ExternalLink, Eye, EyeOff, Globe, Lock, UserRound } from "lucide-react";
import {
  currentStageKey,
  type EventStage,
  type PremiereKind,
  type StageKey,
  type StageState,
} from "@/lib/event-stages";
import type { StageNoticeSummary } from "@/lib/stage-notice-core";
import { NoticeOptIn, NoticeProgressView, NoticeStatus, useStageNoticeRun } from "./stage-notice-sender";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { setStageVisibility } from "./stage-actions";

/** Kolor etykiety stanu (kropka + tekst) w nagłówku etapu. */
const STATE_TONE: Record<StageState, { dot: string; text: string }> = {
  done: { dot: "bg-emerald-500", text: "text-emerald-700 dark:text-emerald-400" },
  ready: { dot: "bg-primary", text: "text-primary" },
  in_progress: { dot: "bg-amber-500", text: "text-amber-700 dark:text-amber-400" },
  todo: { dot: "bg-muted-foreground/40", text: "text-muted-foreground" },
  upcoming: { dot: "bg-muted-foreground/40", text: "text-muted-foreground" },
};

/**
 * Etapy przygotowań (pulpit) jako oś czasu z rozwijanymi etapami. Domyślnie rozwinięty jest tylko
 * bieżący etap (pierwszy niezamknięty). W rozwiniętym etapie: kroki, efekt dla uczestnika i strony,
 * a w etapach z premierą („Program”, „Partnerzy i atrakcje”) — pokazanie treści uczestnikom.
 */
export function EventStagesPanel({
  eventId,
  stages,
  notices = {},
}: {
  eventId: string;
  stages: EventStage[];
  /** Mail do uczestników przy premierze; brak wpisu = szkic albo migracja nieuruchomiona (bez maila). */
  notices?: Partial<Record<PremiereKind, StageNoticeSummary>>;
}) {
  const current = currentStageKey(stages);
  const [open, setOpen] = useState<ReadonlySet<StageKey>>(() => new Set(current ? [current] : []));
  const allOpen = stages.every((s) => open.has(s.key));

  const toggle = (key: StageKey) =>
    setOpen((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });

  return (
    <div className="px-4 py-3 sm:px-5">
      <div className="mb-1 flex justify-end">
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="min-h-11 text-muted-foreground"
          onClick={() => setOpen(allOpen ? new Set() : new Set(stages.map((s) => s.key)))}
        >
          {allOpen ? "Zwiń wszystkie etapy" : "Rozwiń wszystkie etapy"}
        </Button>
      </div>
      {/* Etapy jako bloki (nie lista), żeby lista kroków w etapie nie była zagnieżdżona w innej liście. */}
      <div className="flex flex-col">
        {stages.map((stage, i) => {
          const isOpen = open.has(stage.key);
          const isCurrent = stage.key === current;
          const isLast = i === stages.length - 1;
          const required = stage.steps.filter((s) => !s.optional);
          const counted = required.length > 0 ? required : stage.steps;
          const doneCount = counted.filter((s) => s.done).length;
          const tone = STATE_TONE[stage.state];
          const bodyId = `etap-${stage.key}-tresc`;
          const labelId = `etap-${stage.key}`;
          return (
            <div key={stage.key} className="relative grid grid-cols-[2rem_1fr] gap-x-3 sm:gap-x-4">
              {/* Oś: znacznik etapu i linia do następnego. */}
              <div className="relative flex justify-center" aria-hidden="true">
                {!isLast && <span className="absolute top-9 bottom-0 w-px bg-border" />}
                <span
                  className={cn(
                    "relative z-10 mt-2.5 flex size-8 items-center justify-center rounded-full text-xs font-semibold tabular-nums",
                    stage.state === "done"
                      ? "bg-primary text-primary-foreground"
                      : isCurrent
                        ? "bg-background text-primary ring-2 ring-primary"
                        : "bg-muted text-muted-foreground",
                  )}
                >
                  {stage.state === "done" ? <Check className="size-4" /> : i + 1}
                </span>
              </div>

              <section aria-labelledby={labelId} className={cn("min-w-0", !isLast && "pb-3")}>
                <h3 className="m-0">
                  <button
                    type="button"
                    aria-expanded={isOpen}
                    aria-controls={bodyId}
                    onClick={() => toggle(stage.key)}
                    className={cn(
                      "flex min-h-12 w-full items-center gap-3 rounded-lg px-3 py-2 text-left transition-colors hover:bg-muted/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                      isOpen && "bg-muted/40",
                    )}
                  >
                    <span className="min-w-0 flex-1">
                      <span id={labelId} className="block text-sm font-semibold">
                        <span className="sr-only">Etap {i + 1}: </span>
                        {stage.title}
                      </span>
                      <span className={cn("mt-0.5 flex items-start gap-1.5 text-xs", tone.text)}>
                        <span className={cn("mt-1.5 size-1.5 shrink-0 rounded-full", tone.dot)} aria-hidden="true" />
                        {stage.premiere?.hidden && <Lock className="mt-0.5 size-3 shrink-0" aria-hidden="true" />}
                        <span>{stage.stateLabel}</span>
                      </span>
                    </span>
                    {counted.length > 0 && (
                      <span className="shrink-0 text-xs tabular-nums text-muted-foreground">
                        {doneCount}/{counted.length}
                        <span className="sr-only"> kroków zrobionych</span>
                      </span>
                    )}
                    <ChevronDown
                      className={cn("size-4 shrink-0 text-muted-foreground transition-transform", isOpen && "rotate-180")}
                      aria-hidden="true"
                    />
                  </button>
                </h3>

                {isOpen && (
                  <div id={bodyId} className="flex flex-col gap-3 px-3 pt-2 pb-1">
                    {stage.steps.length > 0 && (
                      <ul className="divide-y overflow-hidden rounded-lg border bg-card">
                        {stage.steps.map((s) => (
                          <li key={s.key} className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2.5">
                            <span
                              className={cn(
                                "flex size-5 shrink-0 items-center justify-center rounded-full border",
                                s.done ? "border-emerald-500 bg-emerald-500 text-white" : "border-muted-foreground/30",
                              )}
                              aria-hidden
                            >
                              {s.done && <Check className="size-3" />}
                            </span>
                            <div className="min-w-0 flex-1">
                              <p className={cn("text-sm font-medium", s.done && "text-muted-foreground")}>
                                {s.title}
                                {s.optional && <span className="font-normal text-muted-foreground"> (opcjonalnie)</span>}
                                <span className="sr-only">{s.done ? ", zrobione" : ", do zrobienia"}</span>
                              </p>
                              <p className="text-xs text-muted-foreground">{s.description}</p>
                            </div>
                            <div className="flex shrink-0 items-center gap-1">
                              {s.extraLink && (
                                <Button asChild variant="ghost" size="sm" className="min-h-11">
                                  <a href={s.extraLink.href} target="_blank" rel="noopener noreferrer">
                                    <ExternalLink /> {s.extraLink.label}
                                  </a>
                                </Button>
                              )}
                              <Button asChild variant={s.done ? "ghost" : "outline"} size="sm" className="min-h-11">
                                <Link href={s.href}>
                                  Przejdź <ArrowRight aria-hidden="true" />
                                </Link>
                              </Button>
                            </div>
                          </li>
                        ))}
                      </ul>
                    )}

                    <div className="grid gap-2 sm:grid-cols-2">
                      <div className="flex gap-2.5 rounded-lg border border-dashed px-3 py-2.5">
                        <UserRound className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden="true" />
                        <div className="min-w-0 text-xs">
                          <p className="font-medium text-foreground">Uczestnik</p>
                          <p className="text-muted-foreground">
                            {stage.attendeeEffect}
                            {stage.premiere?.hidden && (
                              <>
                                {" "}Do premiery widzi „
                                {stage.premiere.kind === "program" ? "Program pojawi się wkrótce" : "Partnerzy pojawią się wkrótce"}”.
                              </>
                            )}
                          </p>
                        </div>
                      </div>
                      {stage.siteEffect && (
                        <div className="flex gap-2.5 rounded-lg border border-dashed px-3 py-2.5">
                          <Globe className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden="true" />
                          <div className="min-w-0 text-xs">
                            <p className="font-medium text-foreground">Strona i obsługa</p>
                            <p className="text-muted-foreground">{stage.siteEffect}</p>
                          </div>
                        </div>
                      )}
                    </div>

                    {stage.premiere && (
                      <PremiereControl eventId={eventId} stage={stage} notice={notices[stage.premiere.kind]} />
                    )}
                  </div>
                )}
              </section>
            </div>
          );
        })}
      </div>
    </div>
  );
}

function PremiereControl({
  eventId,
  stage,
  notice,
}: {
  eventId: string;
  stage: EventStage;
  notice?: StageNoticeSummary;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [confirm, setConfirm] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const premiere = stage.premiere!;
  const sender = useStageNoticeRun(eventId, premiere.kind);
  // Mail przy premierze, gdy jest do kogo pisać (każdy dostaje go raz, także przy ponownej premierze).
  const canNotify = !!notice && notice.pendingNow > 0;
  const [notify, setNotify] = useState(true);
  const [note, setNote] = useState("");
  const what = premiere.kind === "program" ? "agendę i prelegentów" : "partnerów";
  const incomplete = premiere.hidden && stage.state !== "ready";

  function apply(visible: boolean) {
    setError(null);
    startTransition(async () => {
      const result = await setStageVisibility(eventId, premiere.kind, visible);
      if (!result.ok) {
        setError(result.message);
        return;
      }
      setConfirm(false);
      if (visible && canNotify && notify) await sender.run(note.trim() || null);
      router.refresh();
    });
  }

  function sendNotice() {
    startTransition(async () => {
      await sender.run(null);
      router.refresh();
    });
  }

  return (
    <div className="flex flex-col gap-2 border-t pt-3">
      {confirm ? (
        <div className="flex flex-wrap items-center gap-2 text-sm" role="group" aria-live="polite">
          <span className="text-muted-foreground">
            {incomplete
              ? `Etap nie jest jeszcze uzupełniony. Pokazać uczestnikom ${what} mimo to?`
              : `Uczestnicy i goście na stronie zobaczą ${what}.`}
          </span>
          {/* Fokus na potwierdzeniu: przycisk otwierający znika po kliknięciu. */}
          {canNotify && (
            <NoticeOptIn
              kind={premiere.kind}
              audience={notice.pendingNow}
              checked={notify}
              onCheckedChange={setNotify}
              note={note}
              onNoteChange={setNote}
            />
          )}
          <Button type="button" size="sm" className="min-h-11" disabled={pending} autoFocus onClick={() => apply(true)}>
            <Eye aria-hidden="true" /> Pokaż teraz
          </Button>
          <Button type="button" size="sm" variant="ghost" className="min-h-11" onClick={() => setConfirm(false)}>
            Anuluj
          </Button>
        </div>
      ) : premiere.hidden && sender.progress && !sender.progress.done ? (
        // Etap już pokazany, wysyłka trwa; widok odświeży się po jej końcu.
        <NoticeProgressView progress={sender.progress} total={notice?.pendingNow ?? 0} />
      ) : premiere.hidden ? (
        <Button
          type="button"
          size="sm"
          variant={stage.state === "ready" ? "default" : "outline"}
          className="min-h-11 w-fit"
          onClick={() => setConfirm(true)}
        >
          <Eye aria-hidden="true" /> Zamknij etap i pokaż uczestnikom
        </Button>
      ) : (
        <div className="flex flex-wrap items-center gap-2">
          {notice && (
            <NoticeStatus
              kind={premiere.kind}
              notice={notice}
              progress={sender.progress}
              error={sender.error}
              busy={sender.running || pending}
              onSend={sendNotice}
            />
          )}
          <Button
            type="button"
            size="sm"
            variant="ghost"
            className="min-h-11 w-fit"
            disabled={pending || sender.running}
            onClick={() => apply(false)}
          >
            <EyeOff aria-hidden="true" /> Ukryj do premiery
          </Button>
        </div>
      )}
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
    </div>
  );
}
