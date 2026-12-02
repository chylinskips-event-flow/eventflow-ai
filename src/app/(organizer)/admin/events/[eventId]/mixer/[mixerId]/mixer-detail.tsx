"use client";

import { useState, useTransition } from "react";
import { Wand2, RotateCcw, Play, ChevronRight, Square, ExternalLink, Lock, Unlock, AlertTriangle, RefreshCw, Network, Users, LayoutGrid, Repeat, Radio, CheckCircle2 } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { StatTile } from "@/components/admin-section";
import { pluralizePl } from "@/lib/format";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { PageShell } from "@/components/page-shell";
import { TabbedSections } from "@/components/tabbed-sections";
import { MIXER_DEFAULT_TAB, mixerTabs, type MixerTabKey } from "@/lib/organizer-tabs";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { generatePlan, rerollPlan, startMixer, nextRound, resetLive, lockMixer, unlockMixer, recomputeRemaining, rotatePresentToken } from "../actions";
import { ParticipantsPanel } from "./participants-panel";
import { ParamsPanel } from "./params-panel";
import { PlanPanel } from "./plan-panel";
import type { MixerRow, MixerParticipant, MixerRound, PlanRound } from "@/lib/mixer/getters";

type AttendeeOption = { id: string; name: string; company: string | null };

type Props = {
  eventId: string;
  mixer: MixerRow;
  participants: MixerParticipant[];
  plan: PlanRound[];
  rounds: MixerRound[];
  allAttendees: AttendeeOption[];
  existingAttendeeIds: string[];
  /** Zakładka z `?tab=` (resolveTabKey na serwerze). */
  initialTab: MixerTabKey;
};

const STATUS_LABEL: Record<string, string> = {
  draft:     "Szkic",
  generated: "Wygenerowany",
  locked:    "Zablokowany",
  running:   "Aktywny",
  finished:  "Zakończony",
};
const STATUS_VARIANT: Record<string, "outline" | "warning" | "success" | "indigo"> = {
  draft:     "outline",
  generated: "indigo",
  locked:    "success",
  running:   "warning",
  finished:  "outline",
};

// ── Live control panel (sterowanie u organizatora) ────────────────────────────

function LiveControlPanel({
  mixer,
  rounds,
  eventId,
}: {
  mixer: MixerRow;
  rounds: MixerRound[];
  eventId: string;
}) {
  const [startOpen, setStartOpen] = useState(false);
  const [resetOpen, setResetOpen] = useState(false);
  const [isPending, startTransition] = useTransition();

  const activeRound = rounds.find((r) => r.status === "active");
  const totalRounds = rounds.length;
  const isLastRound = activeRound?.round_number === totalRounds;

  function handleStart() {
    startTransition(async () => {
      await startMixer(mixer.id, eventId);
      setStartOpen(false);
    });
  }

  function handleNext() {
    startTransition(async () => {
      await nextRound(mixer.id, eventId);
    });
  }

  function handleReset() {
    startTransition(async () => {
      await resetLive(mixer.id, eventId);
      setResetOpen(false);
    });
  }

  // Start button — plan wygenerowany, mixer jeszcze nie uruchomiony
  if (
    (mixer.status === "generated" || mixer.status === "locked") &&
    rounds.length > 0
  ) {
    return (
      <AlertDialog open={startOpen} onOpenChange={(o) => { if (!isPending) setStartOpen(o); }}>
        <AlertDialogTrigger asChild>
          <Button variant="default">
            <Play className="size-4" />
            Start mixera
          </Button>
        </AlertDialogTrigger>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Uruchomić mixer?</AlertDialogTitle>
            <AlertDialogDescription>
              Runda 1 zostanie uruchomiona natychmiast. Edycja planu, uczestników i parametrów zostanie zablokowana na czas biegu.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={isPending}>Anuluj</AlertDialogCancel>
            <Button onClick={handleStart} disabled={isPending}>
              {isPending ? "Uruchamianie..." : "Uruchom"}
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    );
  }

  // Running — Następna runda / Zakończ (z dialogiem) + Reset
  if (mixer.status === "running") {
    return (
      <div className="flex items-center gap-2">
        <span className="text-sm font-medium text-muted-foreground">
          Runda {activeRound?.round_number ?? "?"}&nbsp;/&nbsp;{totalRounds}
        </span>

        {isLastRound ? (
          // Zakończ — destructive z potwierdzeniem
          <AlertDialog>
            <AlertDialogTrigger asChild>
              <Button variant="destructive" disabled={isPending}>
                <Square className="size-4" />
                Zakończ mixer
              </Button>
            </AlertDialogTrigger>
            <AlertDialogContent>
              <AlertDialogHeader>
                <AlertDialogTitle>Zakończyć mixer?</AlertDialogTitle>
                <AlertDialogDescription>
                  Runda {activeRound?.round_number} zostanie oznaczona jako zakończona i mixer przejdzie do stanu „Zakończony”. Możesz go zresetować do stanu gotowości przyciskiem Resetuj.
                </AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogCancel disabled={isPending}>Anuluj</AlertDialogCancel>
                <Button variant="destructive" onClick={handleNext} disabled={isPending}>
                  {isPending ? "Kończenie..." : "Zakończ"}
                </Button>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>
        ) : (
          // Następna runda — bez potwierdzenia
          <Button onClick={handleNext} disabled={isPending}>
            <ChevronRight className="size-4" />
            {isPending ? "..." : "Następna runda"}
          </Button>
        )}

        <AlertDialog open={resetOpen} onOpenChange={(o) => { if (!isPending) setResetOpen(o); }}>
          <AlertDialogTrigger asChild>
            <Button variant="outline" size="sm" title="Zresetuj do stanu gotowości">
              <RotateCcw className="size-4" />
            </Button>
          </AlertDialogTrigger>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>Zresetować mixer?</AlertDialogTitle>
              <AlertDialogDescription>
                Wszystkie rundy wrócą do stanu pending, mixer będzie ponownie gotowy do uruchomienia. Plan pozostaje bez zmian.
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel disabled={isPending}>Anuluj</AlertDialogCancel>
              <Button variant="destructive" onClick={handleReset} disabled={isPending}>
                {isPending ? "Resetowanie..." : "Resetuj"}
              </Button>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      </div>
    );
  }

  // Finished — tylko Reset
  if (mixer.status === "finished") {
    return (
      <div className="flex items-center gap-2">
        <span className="text-sm text-muted-foreground">Mixer zakończony</span>

        <AlertDialog open={resetOpen} onOpenChange={(o) => { if (!isPending) setResetOpen(o); }}>
          <AlertDialogTrigger asChild>
            <Button variant="outline" size="sm">
              <RotateCcw className="size-4" />
              Resetuj
            </Button>
          </AlertDialogTrigger>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>Zresetować mixer?</AlertDialogTitle>
              <AlertDialogDescription>
                Mixer wróci do stanu gotowości. Plan pozostaje bez zmian.
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel disabled={isPending}>Anuluj</AlertDialogCancel>
              <Button variant="destructive" onClick={handleReset} disabled={isPending}>
                {isPending ? "Resetowanie..." : "Resetuj"}
              </Button>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      </div>
    );
  }

  return null;
}

// ── Baner stanu (blokada, bieg, koniec) ─────────────────────────────────────

function StateBanner({
  icon: Icon,
  tone = "muted",
  rounds,
  children,
}: {
  icon: LucideIcon;
  tone?: "muted" | "live";
  /** Przy biegu: kropki postępu rund. */
  rounds?: MixerRound[];
  children: React.ReactNode;
}) {
  return (
    <div
      className={cn(
        "flex flex-wrap items-center gap-3 rounded-2xl border p-3 text-sm sm:p-4",
        tone === "live"
          ? "border-amber-300 bg-amber-50 text-amber-900 dark:border-amber-800 dark:bg-amber-950/30 dark:text-amber-200"
          : "bg-card text-muted-foreground",
      )}
    >
      <span
        className={cn(
          "flex size-8 shrink-0 items-center justify-center rounded-lg",
          tone === "live" ? "bg-amber-200/70 dark:bg-amber-900/50" : "bg-muted",
        )}
        aria-hidden="true"
      >
        <Icon className={cn("size-4", tone === "live" && "animate-pulse")} />
      </span>
      <p className="min-w-0 flex-1 basis-60">{children}</p>
      {rounds && rounds.length > 0 && (
        <ol className="flex items-center gap-1" aria-label="Postęp rund">
          {rounds.map((r) => (
            <li
              key={r.id}
              title={`R${r.round_number}: ${r.status === "done" ? "zakończona" : r.status === "active" ? "w toku" : "czeka"}`}
              className={cn(
                "flex h-6 min-w-6 items-center justify-center rounded-full px-1.5 text-[11px] font-semibold tabular-nums",
                r.status === "done" && "bg-amber-200/80 text-amber-900 dark:bg-amber-900/60 dark:text-amber-100",
                r.status === "active" && "bg-amber-500 text-white",
                r.status === "pending" && "border border-amber-300 dark:border-amber-800",
              )}
            >
              R{r.round_number}
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}

// ── MixerDetail ───────────────────────────────────────────────────────────────

export function MixerDetail({
  eventId,
  mixer,
  participants,
  plan,
  rounds,
  allAttendees,
  existingAttendeeIds,
  initialTab,
}: Props) {
  const activeCount = participants.filter((p) => p.status === "active").length;
  const droppedCount = participants.filter((p) => p.status === "dropped").length;
  const pendingCount = rounds.filter((r) => r.status === "pending").length;
  const isLive = mixer.status === "locked" || mixer.status === "running" || mixer.status === "finished";

  const [generateError, setGenerateError] = useState<string | null>(null);
  const [rerollOpen, setRerollOpen] = useState(false);
  const [isGenerating, startGenerate] = useTransition();
  const [isRerolling, startReroll] = useTransition();
  const [isLocking, startLockTransition] = useTransition();
  const [isUnlocking, startUnlockTransition] = useTransition();
  const [isRotating, startRotateTransition] = useTransition();
  const [rotateError, setRotateError] = useState<string | null>(null);

  const [recomputeOpen, setRecomputeOpen] = useState(false);
  const [recomputeError, setRecomputeError] = useState<string | null>(null);
  const [recomputeActualTableCount, setRecomputeActualTableCount] = useState<number | null>(null);
  const [isRecomputing, startRecompute] = useTransition();

  function handleGenerate() {
    setGenerateError(null);
    startGenerate(async () => {
      const result = await generatePlan(mixer.id, eventId);
      if (result.status === "error") setGenerateError(result.message ?? "Błąd generacji.");
    });
  }

  function handleReroll() {
    startReroll(async () => {
      await rerollPlan(mixer.id, eventId);
      setRerollOpen(false);
    });
  }

  function handleRecompute() {
    setRecomputeError(null);
    setRecomputeActualTableCount(null);
    startRecompute(async () => {
      const result = await recomputeRemaining(eventId, mixer.id);
      setRecomputeOpen(false);
      if (result.status === "error") {
        setRecomputeError(result.message ?? "Błąd przeliczenia.");
      } else if (result.actualTableCount !== undefined && result.actualTableCount !== mixer.table_count) {
        setRecomputeActualTableCount(result.actualTableCount);
      }
    });
  }

  const showRecomputeButton =
    (mixer.status === "running" || mixer.status === "generated") &&
    droppedCount >= 1 &&
    pendingCount >= 1;

  return (
    <PageShell
      back={{ href: `/admin/events/${eventId}/mixer`, label: "Wszystkie mixery" }}
      icon={Network}
      title={mixer.name}
      badge={
        <Badge variant={STATUS_VARIANT[mixer.status] ?? "outline"}>
          {STATUS_LABEL[mixer.status] ?? mixer.status}
        </Badge>
      }
      actions={
        <>
          {/* Generuj + Przelicz — ukryte gdy mixer aktywny */}
          {!isLive && (
            <>
              <Button
                variant={mixer.status === "draft" ? "default" : "outline"}
                onClick={handleGenerate}
                disabled={isGenerating || activeCount < 2}
                title={activeCount < 2 ? "Potrzeba co najmniej 2 aktywnych uczestników" : undefined}
              >
                <Wand2 className="size-4" />
                {isGenerating ? "Generowanie..." : "Generuj plan"}
              </Button>

              {mixer.status !== "draft" && (
                <AlertDialog open={rerollOpen} onOpenChange={(o) => { if (!isRerolling) setRerollOpen(o); }}>
                  <AlertDialogTrigger asChild>
                    <Button variant="outline" title="Wygeneruj nowy plan z innym ziarnem">
                      <RotateCcw className="size-4" />
                      Przelicz
                    </Button>
                  </AlertDialogTrigger>
                  <AlertDialogContent>
                    <AlertDialogHeader>
                      <AlertDialogTitle>Przelicz plan?</AlertDialogTitle>
                      <AlertDialogDescription>
                        Zostanie wygenerowany nowy plan z innym ziarnem losowości. Istniejący plan i edycje ice-breakerów zostaną zastąpione.
                      </AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                      <AlertDialogCancel disabled={isRerolling}>Anuluj</AlertDialogCancel>
                      <Button variant="destructive" onClick={handleReroll} disabled={isRerolling}>
                        {isRerolling ? "Przeliczanie..." : "Przelicz ponownie"}
                      </Button>
                    </AlertDialogFooter>
                  </AlertDialogContent>
                </AlertDialog>
              )}
            </>
          )}

          {/* Lock — visible gdy generated */}
          {mixer.status === "generated" && (
            <AlertDialog>
              <AlertDialogTrigger asChild>
                <Button variant="outline" size="sm">
                  <Lock className="size-4" />
                  Zablokuj
                </Button>
              </AlertDialogTrigger>
              <AlertDialogContent>
                <AlertDialogHeader>
                  <AlertDialogTitle>Zablokować plan?</AlertDialogTitle>
                  <AlertDialogDescription>
                    Zablokowany plan nie może być edytowany — żadnych zamian uczestników, parametrów ani swapów. Możesz go odblokować w dowolnym momencie.
                  </AlertDialogDescription>
                </AlertDialogHeader>
                <AlertDialogFooter>
                  <AlertDialogCancel>Anuluj</AlertDialogCancel>
                  <Button
                    onClick={() => startLockTransition(async () => { await lockMixer(eventId, mixer.id); })}
                    disabled={isLocking}
                  >
                    {isLocking ? "Blokuję..." : "Zablokuj"}
                  </Button>
                </AlertDialogFooter>
              </AlertDialogContent>
            </AlertDialog>
          )}

          {/* Unlock — visible gdy locked */}
          {mixer.status === "locked" && (
            <Button
              variant="outline"
              size="sm"
              onClick={() => startUnlockTransition(async () => { await unlockMixer(eventId, mixer.id); })}
              disabled={isUnlocking}
            >
              <Unlock className="size-4" />
              {isUnlocking ? "Odblokowuję..." : "Odblokuj"}
            </Button>
          )}

          {/* Rzutnik — widoczny gdy plan wygenerowany lub mixer aktywny */}
          {mixer.present_token && mixer.status !== "draft" && (
            <>
              <div className="inline-flex">
                <Button variant="outline" size="sm" className="rounded-r-none" asChild>
                  <a href={`/p/${mixer.present_token}`} target="_blank" rel="noopener noreferrer">
                    <ExternalLink className="size-4" />
                    Rzutnik
                  </a>
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  className="-ml-px rounded-l-none px-2.5"
                  title="Generuj nowy link rzutnika (unieważnia stary)"
                  disabled={isRotating}
                  onClick={() =>
                    startRotateTransition(async () => {
                      const res = await rotatePresentToken(eventId, mixer.id);
                      setRotateError(res.status === "error" ? (res.message ?? "Coś poszło nie tak.") : null);
                    })
                  }
                >
                  <RefreshCw className={`size-4 ${isRotating ? "animate-spin" : ""}`} aria-hidden="true" />
                  <span className="sr-only">Nowy link</span>
                </Button>
              </div>
              {rotateError && <span className="text-xs text-destructive">{rotateError}</span>}
            </>
          )}

          {/* Przelicz pozostałe rundy — widoczny gdy są rezygnacje i rundy pending */}
          {showRecomputeButton && (
            <AlertDialog open={recomputeOpen} onOpenChange={(o) => { if (!isRecomputing) setRecomputeOpen(o); }}>
              <AlertDialogTrigger asChild>
                <Button variant="outline" size="sm">
                  <RotateCcw className="size-4" />
                  Przelicz pozostałe
                </Button>
              </AlertDialogTrigger>
              <AlertDialogContent>
                <AlertDialogHeader>
                  <AlertDialogTitle>Przeliczyć pozostałe rundy?</AlertDialogTitle>
                  <AlertDialogDescription>
                    Zachowane rundy ({rounds.filter((r) => r.status === "done" || r.status === "active").length}) — w toku i zakończone — pozostają bez zmian.
                    Zostaną przeliczone rundy jeszcze nierozegrane ({pendingCount}) dla {activeCount} aktywnych uczestników.
                    Rezygnacje: {droppedCount}.
                  </AlertDialogDescription>
                </AlertDialogHeader>
                <AlertDialogFooter>
                  <AlertDialogCancel disabled={isRecomputing}>Anuluj</AlertDialogCancel>
                  <Button onClick={handleRecompute} disabled={isRecomputing}>
                    {isRecomputing ? "Przeliczanie..." : "Przelicz"}
                  </Button>
                </AlertDialogFooter>
              </AlertDialogContent>
            </AlertDialog>
          )}

          {/* Live control panel */}
          <LiveControlPanel mixer={mixer} rounds={rounds} eventId={eventId} />
        </>
      }
    >
      {/* Komunikaty i banery stanu — puste nie zajmują miejsca */}
      <div className="flex flex-col gap-3 empty:hidden">
        {generateError && (
          <p className="rounded-xl bg-destructive/10 px-3 py-2 text-sm text-destructive">{generateError}</p>
        )}
        {recomputeError && (
          <p className="rounded-xl bg-destructive/10 px-3 py-2 text-sm text-destructive">{recomputeError}</p>
        )}
        {recomputeActualTableCount !== null && (
          <p className="text-sm text-muted-foreground">
            Przeliczono na {recomputeActualTableCount} stolikach (zmniejszono z powodu mniejszej liczby uczestników).
          </p>
        )}

        {mixer.status === "locked" && (
          <StateBanner icon={Lock}>
            Plan zablokowany — edycja wyłączona. Użyj „Odblokuj” aby przywrócić możliwość zmian.
          </StateBanner>
        )}
        {mixer.status === "running" && (
          <StateBanner icon={Radio} tone="live" rounds={rounds}>
            Mixer w trakcie biegu — edycja planu, uczestników i parametrów jest zablokowana.
          </StateBanner>
        )}
        {mixer.status === "finished" && (
          <StateBanner icon={CheckCircle2}>
            Mixer zakończony — edycja jest zablokowana. Użyj „Resetuj” aby wrócić do stanu gotowości.
          </StateBanner>
        )}

        {/* Baner rezygnacji — pojawia się gdy są dropped i rundy pending */}
        {showRecomputeButton && (
          <div className="flex items-start gap-3 rounded-2xl border border-warning/40 bg-warning/10 p-4 text-sm text-foreground">
            <AlertTriangle className="mt-0.5 size-4 shrink-0 text-warning" aria-hidden="true" />
            {droppedCount} {droppedCount === 1 ? "uczestnik zrezygnował" : "uczestników zrezygnowało"} —
            rundy w toku i zakończone pozostają bez zmian; przelicz rundy jeszcze nierozegrane ({pendingCount}).
          </div>
        )}
      </div>

      <div className="grid grid-cols-3 gap-2 sm:gap-3">
        <StatTile icon={Users} label="Aktywni" value={activeCount} hint={`z ${participants.length} na liście`} />
        <StatTile icon={LayoutGrid} label="Stoliki" value={mixer.table_count} hint={`${mixer.seat_min}–${mixer.seat_max} os.`} />
        <StatTile
          icon={Repeat}
          label={pluralizePl(mixer.rounds_count, ["Runda", "Rundy", "Rund"])}
          value={mixer.rounds_count}
          hint={`po ${mixer.round_minutes} min`}
        />
      </div>

      <TabbedSections
        tabs={mixerTabs({ status: mixer.status, activeCount })}
        initialTab={initialTab}
        defaultTab={MIXER_DEFAULT_TAB}
        idPrefix="mixer"
        ariaLabel="Sekcje mixera"
        panels={{
          uczestnicy: (
            <ParticipantsPanel
              eventId={eventId}
              mixerId={mixer.id}
              participants={participants}
              allAttendees={allAttendees}
              existingAttendeeIds={existingAttendeeIds}
              isLive={isLive}
              mixerStatus={mixer.status}
            />
          ),
          parametry: (
            <ParamsPanel
              eventId={eventId}
              mixer={mixer}
              activeCount={activeCount}
              isLive={isLive}
            />
          ),
          plan: (
            <PlanPanel
              eventId={eventId}
              mixerId={mixer.id}
              plan={plan}
              quality={mixer.quality}
              breakAfterRound={mixer.break_after_round}
              mixerStatus={mixer.status}
            />
          ),
        }}
      />
    </PageShell>
  );
}
