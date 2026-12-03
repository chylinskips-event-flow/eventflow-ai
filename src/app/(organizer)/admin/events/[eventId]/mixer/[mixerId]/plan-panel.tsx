"use client";

import { useState, useTransition, useMemo } from "react";
import { Pencil, RefreshCw, Check, X, Search, Users, ArrowLeftRight, FileSpreadsheet, MessageCircle, Coffee, Network } from "lucide-react";
import { EmptyList } from "@/components/admin-section";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";
import { updateIcebreaker, replaceIcebreaker, swapAssignments } from "../actions";
import { computeQuality } from "@/lib/mixer/assign";
import type { RoundAssignment } from "@/lib/mixer/assign";
import type { PlanRound, QualityJson } from "@/lib/mixer/getters";
import { cn } from "@/lib/utils";

type Props = {
  eventId: string;
  mixerId: string;
  plan: PlanRound[];
  quality: QualityJson | null;
  breakAfterRound: number | null;
  mixerStatus: string;
};

function QualityReport({ quality }: { quality: QualityJson }) {
  const metrics = [
    { label: "Min spotkań",     value: quality.uniqueMeetingsMin, good: quality.uniqueMeetingsMin > 5  },
    { label: "Mediana spotkań", value: quality.uniqueMeetingsMed, good: quality.uniqueMeetingsMed > 10 },
    { label: "Max spotkań",     value: quality.uniqueMeetingsMax, good: true },
    { label: "Powtórzone pary", value: quality.repeatedPairs,     good: quality.repeatedPairs === 0, bad: quality.repeatedPairs > 5 },
    { label: "Incydenty klas.", value: quality.clusterIncidents,  good: quality.clusterIncidents === 0, bad: quality.clusterIncidents > 0 },
  ];

  return (
    <div className="grid grid-cols-3 gap-2 sm:grid-cols-5">
      {metrics.map((m) => (
        <div
          key={m.label}
          className={cn(
            "flex flex-col gap-0.5 rounded-2xl border px-3 py-2.5",
            m.bad
              ? "border-destructive/40 bg-destructive/5"
              : m.good
                ? "border-green-200 bg-green-50 dark:border-green-800/40 dark:bg-green-950/20"
                : "bg-card",
          )}
        >
          <span className="text-xs leading-tight text-muted-foreground">{m.label}</span>
          <span className="text-xl font-semibold tabular-nums">{m.value}</span>
        </div>
      ))}
    </div>
  );
}

function IcebreakerEdit({
  icebreakerId,
  mixerId,
  eventId,
  question,
  isCustom,
}: {
  icebreakerId: string;
  mixerId: string;
  eventId: string;
  question: string;
  isCustom: boolean;
}) {
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState(question);
  const [isPending, start] = useTransition();

  function handleSave() {
    start(async () => {
      await updateIcebreaker(icebreakerId, mixerId, eventId, value);
      setEditing(false);
    });
  }

  function handleReplace() {
    start(async () => {
      await replaceIcebreaker(icebreakerId, mixerId, eventId);
    });
  }

  if (editing) {
    return (
      <div className="flex gap-1.5">
        <Input
          value={value}
          onChange={(e) => setValue(e.target.value)}
          className="h-8 text-sm flex-1"
          autoFocus
        />
        <Button size="sm" variant="ghost" onClick={handleSave} disabled={isPending}>
          <Check className="size-3.5" />
        </Button>
        <Button size="sm" variant="ghost" onClick={() => { setEditing(false); setValue(question); }}>
          <X className="size-3.5" />
        </Button>
      </div>
    );
  }

  return (
    <div className="flex items-start gap-2 rounded-xl bg-muted/50 py-2 pr-1 pl-3">
      <MessageCircle className="mt-0.5 size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
      <p className="flex-1 text-sm">{question}</p>
      <div className="flex shrink-0 items-center gap-0.5">
        {isCustom && <Badge variant="outline" className="bg-card px-1.5 py-0 text-[10px]">własne</Badge>}
        <Button
          size="sm"
          variant="ghost"
          className="size-7 p-0"
          onClick={() => setEditing(true)}
          title="Edytuj pytanie"
          aria-label="Edytuj pytanie"
        >
          <Pencil className="size-3" />
        </Button>
        <Button
          size="sm"
          variant="ghost"
          className="size-7 p-0"
          onClick={handleReplace}
          disabled={isPending}
          title="Wymień na inne pytanie z banku"
          aria-label="Wymień na inne pytanie z banku"
        >
          <RefreshCw className="size-3" />
        </Button>
      </div>
    </div>
  );
}

function DeltaRow({ label, before, after }: { label: string; before: number; after: number }) {
  const diff = after - before;
  return (
    <div className="flex items-center justify-between text-sm">
      <span className="text-muted-foreground">{label}</span>
      <span
        className={cn(
          "tabular-nums font-medium",
          diff > 0 && "text-destructive",
          diff < 0 && "text-green-600 dark:text-green-400",
        )}
      >
        {before} → {after}
        {diff !== 0 && (
          <span className="ml-1 text-xs opacity-70">
            ({diff > 0 ? "+" : ""}{diff})
          </span>
        )}
      </span>
    </div>
  );
}

function SwapDialog({
  open,
  onClose,
  sourcePid,
  sourceName,
  sourceTableNumber,
  round,
  plan,
  eventId,
  mixerId,
}: {
  open: boolean;
  onClose: () => void;
  sourcePid: string;
  sourceName: string;
  sourceTableNumber: number;
  round: PlanRound;
  plan: PlanRound[];
  eventId: string;
  mixerId: string;
}) {
  const [targetPid, setTargetPid] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  const delta = useMemo(() => {
    if (!targetPid) return null;

    // Find target table number
    let targetTableNumber: number | null = null;
    for (const table of round.tables) {
      if (table.participants.some((p) => p.id === targetPid)) {
        targetTableNumber = table.tableNumber;
        break;
      }
    }
    if (targetTableNumber === null) return null;

    // Convert plan → RoundAssignment[]
    const toRAs = (overrides?: { roundNumber: number; tableNumber: number; swapFrom: string; swapTo: string }): RoundAssignment[] =>
      plan.flatMap((r) =>
        r.tables.map((t) => ({
          roundNumber: r.roundNumber,
          tableNumber: t.tableNumber,
          participantIds: t.participants.map((p) => {
            if (
              overrides &&
              r.roundNumber === overrides.roundNumber &&
              t.tableNumber === overrides.tableNumber
            ) {
              return p.id === overrides.swapFrom ? overrides.swapTo : p.id;
            }
            return p.id;
          }),
        }))
      );

    // Apply swap in both tables
    const afterRAs: RoundAssignment[] = plan.flatMap((r) =>
      r.tables.map((t) => {
        if (r.roundNumber !== round.roundNumber) {
          return {
            roundNumber: r.roundNumber,
            tableNumber: t.tableNumber,
            participantIds: t.participants.map((p) => p.id),
          };
        }
        let pids = t.participants.map((p) => p.id);
        if (t.tableNumber === sourceTableNumber) {
          pids = pids.map((id) => (id === sourcePid ? targetPid! : id));
        } else if (t.tableNumber === targetTableNumber) {
          pids = pids.map((id) => (id === targetPid ? sourcePid : id));
        }
        return { roundNumber: r.roundNumber, tableNumber: t.tableNumber, participantIds: pids };
      })
    );

    const beforeRAs = toRAs();
    const before = computeQuality(beforeRAs);
    const after = computeQuality(afterRAs);
    return { before, after };
  }, [targetPid, sourcePid, sourceTableNumber, round, plan]);

  function handleConfirm() {
    if (!targetPid) return;
    startTransition(async () => {
      await swapAssignments(eventId, mixerId, round.roundNumber, sourcePid, targetPid);
      onClose();
    });
  }

  return (
    <Dialog open={open} onOpenChange={(o) => { if (!o && !isPending) onClose(); }}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Zamień {sourceName}</DialogTitle>
          <DialogDescription>
            Runda {round.roundNumber} · Stół {sourceTableNumber}
          </DialogDescription>
        </DialogHeader>

        {/* Przewijalna lista celów */}
        <div className="max-h-[40vh] overflow-y-auto flex flex-col gap-4 py-2 pr-1">
          {round.tables
            .filter((t) => t.tableNumber !== sourceTableNumber)
            .map((table) => (
              <div key={table.tableNumber}>
                <p className="mb-1.5 text-xs font-medium text-muted-foreground uppercase tracking-wide">
                  Stół {table.tableNumber}
                </p>
                <div className="flex flex-col gap-1">
                  {table.participants.map((p) => (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => setTargetPid(p.id)}
                      className={cn(
                        "rounded-lg border px-3 py-2 text-left text-sm transition-colors hover:bg-accent",
                        targetPid === p.id && "border-primary bg-accent font-medium",
                      )}
                    >
                      {p.display_name}
                      {p.company && (
                        <span className="ml-1.5 text-xs opacity-60">· {p.company}</span>
                      )}
                    </button>
                  ))}
                </div>
              </div>
            ))}
        </div>

        {/* Delta jakości — poza obszarem przewijania, zawsze widoczna */}
        {delta && (
          <div className="rounded-lg border bg-muted/30 p-3 flex flex-col gap-1.5">
            <p className="text-xs font-medium text-muted-foreground mb-1">Podgląd zmiany jakości</p>
            <DeltaRow
              label="Powtórzone pary"
              before={delta.before.repeatedPairs}
              after={delta.after.repeatedPairs}
            />
            <DeltaRow
              label="Incydenty klastrów"
              before={delta.before.clusterIncidents}
              after={delta.after.clusterIncidents}
            />
          </div>
        )}

        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={isPending}>
            Anuluj
          </Button>
          <Button onClick={handleConfirm} disabled={!targetPid || isPending}>
            {isPending ? "Zatwierdzam..." : "Zatwierdź zamianę"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function RoundsView({
  plan,
  breakAfterRound,
  eventId,
  mixerId,
  mixerStatus,
}: {
  plan: PlanRound[];
  breakAfterRound: number | null;
  eventId: string;
  mixerId: string;
  mixerStatus: string;
}) {
  const [swapTarget, setSwapTarget] = useState<{
    pid: string;
    name: string;
    tableNumber: number;
    round: PlanRound;
  } | null>(null);

  const canSwap = mixerStatus === "generated";

  return (
    <div className="flex flex-col gap-6">
      {plan.map((round) => (
        <section key={round.roundNumber} className="flex flex-col gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <span className="flex size-7 items-center justify-center rounded-full bg-primary text-xs font-bold text-primary-foreground" aria-hidden="true">
              {round.roundNumber}
            </span>
            <h3 className="font-semibold">Runda {round.roundNumber}</h3>
            <span className="text-xs text-muted-foreground">
              · {round.tables.length} {round.tables.length === 1 ? "stolik" : round.tables.length < 5 ? "stoliki" : "stolików"}
            </span>
            {breakAfterRound === round.roundNumber && (
              <span className="ml-auto inline-flex items-center gap-1 rounded-full bg-amber-100 px-2.5 py-0.5 text-xs font-medium text-amber-800 dark:bg-amber-950/40 dark:text-amber-300">
                <Coffee className="size-3.5" aria-hidden="true" />
                Przerwa po tej rundzie
              </span>
            )}
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            {round.tables.map((table) => (
              <div key={table.tableNumber} className="flex flex-col gap-3 rounded-2xl border bg-card p-4 shadow-xs">
                <div className="flex items-center justify-between">
                  <span className="text-sm font-semibold">Stół {table.tableNumber}</span>
                  <span className="rounded-full bg-muted px-2 py-0.5 text-xs text-muted-foreground">{table.participants.length} os.</span>
                </div>
                <ul className="-mx-1 flex flex-col text-sm">
                  {table.participants.map((p) => (
                    <li key={p.id} className="group flex items-center gap-2 rounded-lg px-1 py-1 hover:bg-muted/50">
                      <span className="flex size-6 shrink-0 items-center justify-center rounded-full bg-primary/10 text-[10px] font-semibold text-primary" aria-hidden="true">
                        {p.display_name.split(/\s+/).slice(0, 2).map((w) => w[0]?.toUpperCase() ?? "").join("")}
                      </span>
                      <span className="min-w-0 flex-1 truncate">
                        {p.display_name}
                        {p.company && <span className="text-xs text-muted-foreground"> · {p.company}</span>}
                      </span>
                      {canSwap && (
                        <button
                          type="button"
                          className="shrink-0 rounded-md p-1 text-muted-foreground transition-opacity hover:bg-accent hover:text-foreground focus-visible:opacity-100 sm:opacity-0 sm:group-hover:opacity-100"
                          title="Zamień uczestnika"
                          aria-label={`Zamień uczestnika: ${p.display_name}`}
                          onClick={() =>
                            setSwapTarget({
                              pid: p.id,
                              name: p.display_name,
                              tableNumber: table.tableNumber,
                              round,
                            })
                          }
                        >
                          <ArrowLeftRight className="size-3.5" aria-hidden="true" />
                        </button>
                      )}
                    </li>
                  ))}
                </ul>
                {table.icebreakerId && (
                  <IcebreakerEdit
                    icebreakerId={table.icebreakerId}
                    mixerId={mixerId}
                    eventId={eventId}
                    question={table.question ?? ""}
                    isCustom={table.icebreakerIsCustom}
                  />
                )}
              </div>
            ))}
          </div>
        </section>
      ))}

      {swapTarget && (
        <SwapDialog
          // Nowy wybór = świeży dialog (bez wybranego celu z poprzedniej zamiany).
          key={`${swapTarget.round.roundNumber}:${swapTarget.pid}`}
          open={!!swapTarget}
          onClose={() => setSwapTarget(null)}
          sourcePid={swapTarget.pid}
          sourceName={swapTarget.name}
          sourceTableNumber={swapTarget.tableNumber}
          round={swapTarget.round}
          plan={plan}
          eventId={eventId}
          mixerId={mixerId}
        />
      )}
    </div>
  );
}

function ParticipantPathView({ plan }: { plan: PlanRound[] }) {
  const [query, setQuery] = useState("");

  // Build map: participantId → name
  const nameMap = new Map<string, string>();
  for (const round of plan) {
    for (const table of round.tables) {
      for (const p of table.participants) {
        nameMap.set(p.id, p.display_name);
      }
    }
  }

  // Build path map: participantId → [{roundNumber, tableNumber}]
  const pathMap = new Map<string, { roundNumber: number; tableNumber: number }[]>();
  for (const round of plan) {
    for (const table of round.tables) {
      for (const p of table.participants) {
        if (!pathMap.has(p.id)) pathMap.set(p.id, []);
        pathMap.get(p.id)!.push({ roundNumber: round.roundNumber, tableNumber: table.tableNumber });
      }
    }
  }

  const filtered = [...nameMap.entries()].filter(([, name]) =>
    name.toLowerCase().includes(query.toLowerCase()),
  );

  return (
    <div className="flex flex-col gap-4">
      <div className="relative">
        <Search className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
        <Input
          placeholder="Szukaj uczestnika..."
          className="pl-9"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
      </div>
      {query.trim() === "" ? (
        <p className="text-center text-sm text-muted-foreground py-6">
          Wpisz imię lub nazwisko uczestnika, aby zobaczyć jego ścieżkę.
        </p>
      ) : filtered.length === 0 ? (
        <p className="text-center text-sm text-muted-foreground py-6">Brak wyników.</p>
      ) : (
        <div className="flex flex-col gap-3">
          {filtered.map(([id, name]) => {
            const path = pathMap.get(id) ?? [];
            return (
              <div key={id} className="rounded-2xl border bg-card p-4 shadow-xs">
                <p className="mb-2 font-medium">{name}</p>
                <div className="flex flex-wrap gap-2">
                  {path.map((p) => (
                    <span key={p.roundNumber} className="rounded-full bg-muted px-2.5 py-1 text-xs">
                      <span className="font-semibold">R{p.roundNumber}</span> → Stół {p.tableNumber}
                    </span>
                  ))}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

export function PlanPanel({ eventId, mixerId, plan, quality, breakAfterRound, mixerStatus }: Props) {
  if (plan.length === 0) {
    return (
      <EmptyList
        icon={Network}
        title="Plan nie został jeszcze wygenerowany."
        text="Dodaj uczestników, ustaw parametry i kliknij „Generuj plan”."
      />
    );
  }

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-semibold">{quality ? "Raport jakości" : "Plan rozsadzenia"}</h3>
          <Button variant="outline" size="sm" asChild>
            <a href={`/admin/events/${eventId}/mixer/${mixerId}/export`}>
              <FileSpreadsheet className="size-4" aria-hidden="true" />
              Eksportuj do arkusza
            </a>
          </Button>
        </div>
        {quality && <QualityReport quality={quality} />}
      </div>

      <Tabs defaultValue="rundy">
        <TabsList>
          <TabsTrigger value="rundy">Rundy</TabsTrigger>
          <TabsTrigger value="uczestnicy">
            <Users className="size-3.5 mr-1" />
            Ścieżki uczestników
          </TabsTrigger>
        </TabsList>
        <TabsContent value="rundy" className="mt-4">
          <RoundsView
            plan={plan}
            breakAfterRound={breakAfterRound}
            eventId={eventId}
            mixerId={mixerId}
            mixerStatus={mixerStatus}
          />
        </TabsContent>
        <TabsContent value="uczestnicy" className="mt-4">
          <ParticipantPathView plan={plan} />
        </TabsContent>
      </Tabs>
    </div>
  );
}
