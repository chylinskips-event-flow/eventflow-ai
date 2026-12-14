"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Check, Eye, EyeOff, ExternalLink, Globe, UserRound } from "lucide-react";
import { currentStageKey, type EventStage, type StageState } from "@/lib/event-stages";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { setStageVisibility } from "./stage-actions";

const STATE_STYLE: Record<StageState, string> = {
  done: "bg-emerald-500/10 text-emerald-700 dark:text-emerald-400",
  ready: "bg-primary/10 text-primary",
  in_progress: "bg-amber-500/10 text-amber-700 dark:text-amber-400",
  todo: "bg-muted text-muted-foreground",
  upcoming: "bg-muted text-muted-foreground",
};

/**
 * Etapy przygotowań (pulpit): przy każdym etapie kroki, stan i efekt dla uczestnika oraz strony.
 * Etapy z premierą („Program”, „Partnerzy i atrakcje”) mają przycisk pokazania uczestnikom.
 */
export function EventStagesPanel({ eventId, stages }: { eventId: string; stages: EventStage[] }) {
  const current = currentStageKey(stages);
  return (
    <div className="divide-y">
      {stages.map((stage, i) => (
        <section
          key={stage.key}
          aria-labelledby={`etap-${stage.key}`}
          className={cn("flex flex-col gap-3 px-4 py-4", stage.key === current && "bg-primary/[0.03]")}
          aria-current={stage.key === current ? "step" : undefined}
        >
          <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1">
            <span
              className={cn(
                "flex size-7 shrink-0 items-center justify-center rounded-full border text-xs font-semibold",
                stage.state === "done" ? "border-primary bg-primary text-primary-foreground" : "text-muted-foreground",
              )}
              aria-hidden
            >
              {stage.state === "done" ? <Check className="size-4" /> : i + 1}
            </span>
            <h3 id={`etap-${stage.key}`} className="text-sm font-semibold">
              <span className="sr-only">Etap {i + 1}: </span>
              {stage.title}
            </h3>
            <span className={cn("rounded-full px-2.5 py-0.5 text-xs font-medium", STATE_STYLE[stage.state])}>
              {stage.stateLabel}
            </span>
          </div>

          {stage.steps.length > 0 && (
            <ul className="flex flex-col gap-2 sm:pl-10">
              {stage.steps.map((s) => (
                <li key={s.key} className="flex min-w-0 flex-wrap items-center gap-3">
                  <span
                    className={cn(
                      "flex size-5 shrink-0 items-center justify-center rounded-full border",
                      s.done ? "border-primary bg-primary text-primary-foreground" : "text-muted-foreground",
                    )}
                    aria-hidden
                  >
                    {s.done && <Check className="size-3" />}
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-medium">
                      {s.title}
                      {s.optional && <span className="font-normal text-muted-foreground"> (opcjonalnie)</span>}
                      <span className="sr-only">{s.done ? ", zrobione" : ", do zrobienia"}</span>
                    </p>
                    <p className="text-xs text-muted-foreground">{s.description}</p>
                  </div>
                  <div className="flex shrink-0 flex-wrap items-center gap-2">
                    {s.extraLink && (
                      <Button asChild variant="ghost" size="sm" className="min-h-11">
                        <a href={s.extraLink.href} target="_blank" rel="noopener noreferrer">
                          <ExternalLink /> {s.extraLink.label}
                        </a>
                      </Button>
                    )}
                    <Button asChild variant={s.done ? "ghost" : "outline"} size="sm" className="min-h-11">
                      <Link href={s.href}>Przejdź</Link>
                    </Button>
                  </div>
                </li>
              ))}
            </ul>
          )}

          <div className="flex flex-col gap-1 rounded-lg bg-muted/50 px-3 py-2 text-xs sm:ml-10">
            <p className="flex gap-2">
              <UserRound className="mt-0.5 size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
              <span>
                <span className="font-medium">Uczestnik: </span>
                {stage.attendeeEffect}
                {stage.premiere?.hidden && (
                  <span className="text-muted-foreground">
                    {" "}Do premiery widzi „{stage.premiere.kind === "program" ? "Program pojawi się wkrótce" : "Partnerzy pojawią się wkrótce"}”.
                  </span>
                )}
              </span>
            </p>
            {stage.siteEffect && (
              <p className="flex gap-2">
                <Globe className="mt-0.5 size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
                <span>{stage.siteEffect}</span>
              </p>
            )}
          </div>

          {stage.premiere && <PremiereControl eventId={eventId} stage={stage} />}
        </section>
      ))}
    </div>
  );
}

function PremiereControl({ eventId, stage }: { eventId: string; stage: EventStage }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [confirm, setConfirm] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const premiere = stage.premiere!;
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
      router.refresh();
    });
  }

  return (
    <div className="flex flex-col gap-2 sm:ml-10">
      {confirm ? (
        <div className="flex flex-wrap items-center gap-2 text-sm" role="group" aria-live="polite">
          <span className="text-muted-foreground">
            {incomplete
              ? `Etap nie jest jeszcze uzupełniony. Pokazać uczestnikom ${what} mimo to?`
              : `Uczestnicy i goście na stronie zobaczą ${what}.`}
          </span>
          {/* Fokus na potwierdzeniu: przycisk otwierający znika po kliknięciu. */}
          <Button type="button" size="sm" className="min-h-11" disabled={pending} autoFocus onClick={() => apply(true)}>
            <Eye aria-hidden="true" /> Pokaż teraz
          </Button>
          <Button type="button" size="sm" variant="ghost" className="min-h-11" onClick={() => setConfirm(false)}>
            Anuluj
          </Button>
        </div>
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
        <Button
          type="button"
          size="sm"
          variant="ghost"
          className="min-h-11 w-fit"
          disabled={pending}
          onClick={() => apply(false)}
        >
          <EyeOff aria-hidden="true" /> Ukryj do premiery
        </Button>
      )}
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
    </div>
  );
}
