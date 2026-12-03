"use client";

import { useState, useTransition } from "react";
import {
  drawLotteryWinner,
  excludeLotteryAttendee,
  resetLotteryExclusions,
  restoreLotteryAttendee,
} from "./actions";
import { Ban, PartyPopper, RotateCcw, Sparkles, Ticket, Users } from "lucide-react";
import { Button } from "@/components/ui/button";
import { StatTile } from "@/components/admin-section";
import { pluralizePl } from "@/lib/format";
import { cn } from "@/lib/utils";

type Attendee = {
  id: string;
  first_name: string | null;
  last_name: string | null;
  company: string | null;
  points: number;
};

type Winner = Attendee & { tickets: number };

const ticketsLabel = (n: number) => `${n} ${pluralizePl(n, ["bilet", "bilety", "biletów"])}`;

function fullName(a: Pick<Attendee, "first_name" | "last_name">) {
  return [a.first_name, a.last_name].filter(Boolean).join(" ") || "Uczestnik";
}

function initials(a: Pick<Attendee, "first_name" | "last_name">) {
  return ((a.first_name?.[0] ?? "") + (a.last_name?.[0] ?? "")).toUpperCase() || "?";
}

export function LotteryClient({
  eventId,
  pointsPerTicket,
  eligible,
  initialExcludedIds = [],
}: {
  eventId: string;
  pointsPerTicket: number;
  eligible: Attendee[];
  /** Wykluczenia zapisane w bazie (obowiązują też po odświeżeniu strony). */
  initialExcludedIds?: string[];
}) {
  const [excludedIds, setExcludedIds] = useState<Set<string>>(() => new Set(initialExcludedIds));
  const [winner, setWinner] = useState<Winner | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  const poolSize = eligible.filter((a) => !excludedIds.has(a.id)).length;
  const totalTickets = eligible
    .filter((a) => !excludedIds.has(a.id))
    .reduce((s, a) => s + Math.floor(a.points / pointsPerTicket), 0);

  function draw() {
    setError(null);
    startTransition(async () => {
      const result = await drawLotteryWinner(eventId, [...excludedIds]);
      if (result.status === "error") {
        setError(result.message);
      } else if (result.status === "empty") {
        setError("Pula losowania jest pusta.");
      } else {
        setWinner(result.winner);
      }
    });
  }

  function excludeWinner() {
    if (!winner) return;
    const id = winner.id;
    setError(null);
    startTransition(async () => {
      const result = await excludeLotteryAttendee(eventId, id);
      if (result.status === "error") {
        setError(result.message);
        return;
      }
      setExcludedIds((prev) => new Set([...prev, id]));
      setWinner(null);
    });
  }

  function restore(id: string) {
    setError(null);
    startTransition(async () => {
      const result = await restoreLotteryAttendee(eventId, id);
      if (result.status === "error") {
        setError(result.message);
        return;
      }
      setExcludedIds((prev) => {
        const next = new Set(prev);
        next.delete(id);
        return next;
      });
    });
  }

  function reset() {
    setError(null);
    startTransition(async () => {
      const result = await resetLotteryExclusions(eventId);
      if (result.status === "error") {
        setError(result.message);
        return;
      }
      setExcludedIds(new Set());
      setWinner(null);
    });
  }

  const chance = (tickets: number) =>
    totalTickets > 0 ? Math.round((tickets / totalTickets) * 1000) / 10 : 0;

  return (
    <div className="flex flex-col gap-4">
      <div className="grid grid-cols-3 gap-2 sm:gap-3">
        <StatTile icon={Users} label="W puli" value={poolSize} hint="uczestników" />
        <StatTile icon={Ticket} label="Bilety w puli" value={totalTickets} />
        <StatTile icon={Ban} label="Wykluczeni" value={excludedIds.size} />
      </div>

      {/* Wynik losowania */}
      {winner && (
        <section
          aria-live="polite"
          className="relative overflow-hidden rounded-2xl border-2 border-primary bg-primary/5 p-5 sm:p-6"
        >
          <PartyPopper className="absolute -right-3 -top-3 size-24 text-primary/10" aria-hidden="true" />
          <p className="text-xs font-semibold uppercase tracking-wider text-primary">Wylosowany uczestnik</p>
          <div className="mt-3 flex items-center gap-4">
            <span
              className="flex size-16 shrink-0 items-center justify-center rounded-2xl bg-primary text-xl font-bold text-primary-foreground shadow-sm"
              aria-hidden="true"
            >
              {initials(winner)}
            </span>
            <div className="flex min-w-0 flex-col">
              <span className="text-2xl font-bold leading-tight tracking-tight">{fullName(winner)}</span>
              {winner.company && (
                <span className="text-sm text-muted-foreground">{winner.company}</span>
              )}
              <span className="mt-1 text-sm text-muted-foreground">
                {winner.points} pkt · {ticketsLabel(winner.tickets)}
              </span>
            </div>
          </div>
          <div className="mt-5 flex flex-wrap gap-2">
            <Button variant="outline" className="bg-card" onClick={excludeWinner} disabled={isPending}>
              <Ban className="size-4" aria-hidden="true" />
              Wyklucz i losuj dalej
            </Button>
            <Button variant="ghost" onClick={() => setWinner(null)}>
              Zamknij
            </Button>
          </div>
        </section>
      )}

      {/* Kontrolki */}
      <section className="flex flex-col items-center gap-4 rounded-2xl border bg-card px-5 py-7 text-center shadow-xs">
        <span className="flex size-14 items-center justify-center rounded-2xl bg-amber-100 text-amber-700 dark:bg-amber-950/40 dark:text-amber-300" aria-hidden="true">
          <Ticket className="size-7" />
        </span>
        {poolSize === 0 ? (
          <p className="max-w-sm text-sm text-muted-foreground">
            Pula losowania jest pusta — wszyscy kwalifikujący się uczestnicy
            zostali wykluczeni lub nikt nie ma wystarczającej liczby punktów.
          </p>
        ) : (
          <>
            <div className="flex flex-col gap-1">
              <p className="font-semibold">
                {poolSize} {pluralizePl(poolSize, ["uczestnik", "uczestników", "uczestników"])} · {ticketsLabel(totalTickets)}
              </p>
              <p className="max-w-sm text-sm text-muted-foreground">
                Każdy bilet to jedna szansa. Wylosowana osoba nie znika z puli, dopóki jej nie wykluczysz.
              </p>
            </div>
            <Button size="lg" className="min-w-40 rounded-full" onClick={draw} disabled={isPending || poolSize === 0}>
              <Sparkles className="size-4" aria-hidden="true" />
              {isPending ? "Losowanie..." : "Losuj"}
            </Button>
          </>
        )}

        {error && <p className="text-sm text-destructive">{error}</p>}

        {excludedIds.size > 0 && (
          <Button variant="ghost" size="sm" onClick={reset} disabled={isPending}>
            <RotateCcw className="size-4" aria-hidden="true" />
            Resetuj wykluczenia ({excludedIds.size})
          </Button>
        )}
      </section>

      {/* Lista uczestników z pulą biletów */}
      <section className="flex flex-col gap-3 rounded-2xl border bg-card p-4 shadow-xs sm:p-5">
        <h2 className="text-sm font-semibold">
          Kwalifikujący się uczestnicy ({eligible.length})
        </h2>
        {eligible.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            Żaden uczestnik nie ma jeszcze wystarczającej liczby punktów.
          </p>
        ) : (
          <ul className="-mx-2 flex flex-col">
            {eligible.map((a) => {
              const excluded = excludedIds.has(a.id);
              const tickets = Math.floor(a.points / pointsPerTicket);
              const pct = excluded ? 0 : chance(tickets);
              return (
                <li
                  key={a.id}
                  className={cn(
                    "flex items-center gap-3 rounded-xl px-2 py-2 text-sm",
                    excluded ? "text-muted-foreground" : "hover:bg-muted/50",
                  )}
                >
                  <span
                    className={cn(
                      "flex size-9 shrink-0 items-center justify-center rounded-full text-xs font-semibold",
                      excluded ? "bg-muted" : "bg-primary/10 text-primary",
                    )}
                    aria-hidden="true"
                  >
                    {initials(a)}
                  </span>
                  <div className="flex min-w-0 flex-1 flex-col gap-1">
                    <span className={cn("truncate font-medium", excluded && "line-through")}>
                      {fullName(a)}
                      {a.company && (
                        <span className="font-normal text-muted-foreground"> · {a.company}</span>
                      )}
                    </span>
                    {!excluded && (
                      <span className="flex items-center gap-2">
                        <span className="h-1.5 w-full max-w-40 overflow-hidden rounded-full bg-muted">
                          <span className="block h-full rounded-full bg-primary" style={{ width: `${Math.max(pct, 2)}%` }} />
                        </span>
                        <span className="shrink-0 text-xs tabular-nums text-muted-foreground">{pct.toLocaleString("pl-PL")}% szans</span>
                      </span>
                    )}
                  </div>
                  <div className="flex shrink-0 items-center gap-2">
                    {excluded ? (
                      <Button
                        variant="outline"
                        size="sm"
                        disabled={isPending}
                        onClick={() => restore(a.id)}
                      >
                        Przywróć
                      </Button>
                    ) : (
                      <span className="rounded-full bg-amber-100 px-2.5 py-0.5 text-xs font-semibold text-amber-800 dark:bg-amber-950/40 dark:text-amber-300">
                        {ticketsLabel(tickets)}
                      </span>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </div>
  );
}
