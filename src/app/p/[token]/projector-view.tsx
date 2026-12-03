"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Clock, Handshake, MessageCircleQuestion, PartyPopper, type LucideIcon } from "lucide-react";
import type { MixerLiveState, ProjectorTable } from "@/lib/mixer/getters";
import { projectorAccentStyle } from "@/lib/projector-theme";
import { cn } from "@/lib/utils";

// ── Odliczanie rundy ──────────────────────────────────────────────────────────

function useRemaining(startedAt: string | null, roundMinutes: number) {
  const [remaining, setRemaining] = useState<number | null>(null);
  useEffect(() => {
    if (!startedAt) return;
    function calc() {
      const endMs = new Date(startedAt!).getTime() + roundMinutes * 60_000;
      return Math.max(0, endMs - Date.now());
    }
    // Pierwszy odczyt po zamontowaniu (bez różnicy serwer/klient przy hydratacji).
    const first = setTimeout(() => setRemaining(calc()), 0);
    const id = setInterval(() => setRemaining(calc()), 1_000);
    return () => {
      clearTimeout(first);
      clearInterval(id);
    };
  }, [startedAt, roundMinutes]);
  return remaining;
}

function Countdown({ remaining }: { remaining: number | null }) {
  if (remaining === null) return null;
  if (remaining === 0) {
    return <span className="text-3xl font-semibold text-orange-300">czas minął</span>;
  }
  const m = Math.floor(remaining / 60_000);
  const s = Math.floor((remaining % 60_000) / 1_000);
  return (
    <span className="text-5xl font-bold tabular-nums text-white lg:text-6xl">
      {String(m).padStart(2, "0")}:{String(s).padStart(2, "0")}
    </span>
  );
}

function RoundProgress({ remaining, roundMinutes }: { remaining: number | null; roundMinutes: number }) {
  if (remaining === null) return null;
  const total = roundMinutes * 60_000;
  const pct = total > 0 ? Math.min(100, Math.max(0, ((total - remaining) / total) * 100)) : 100;
  return (
    <div className="h-2 overflow-hidden rounded-full bg-white/10" aria-hidden="true">
      <div
        className={cn("h-full rounded-full transition-[width] duration-1000", remaining === 0 ? "bg-orange-400" : "bg-[var(--proj)]")}
        style={{ width: `${pct}%` }}
      />
    </div>
  );
}

// ── Stół ──────────────────────────────────────────────────────────────────────

function TableCard({ table }: { table: ProjectorTable }) {
  return (
    <div data-slot="mixer-table" className="flex flex-col gap-4 rounded-3xl border border-white/10 bg-white/[0.04] p-5 lg:p-6">
      <div className="flex items-center gap-4">
        <span className="sr-only">Stół {table.tableNumber}</span>
        <span
          aria-hidden="true"
          className="flex size-14 shrink-0 flex-col items-center justify-center rounded-2xl bg-[var(--proj)] text-white shadow-lg shadow-black/30"
        >
          <span className="text-[10px] font-bold uppercase tracking-widest opacity-80">Stół</span>
          <span className="text-2xl leading-none font-black">{table.tableNumber}</span>
        </span>
        <p className="text-sm font-semibold uppercase tracking-widest text-slate-400">
          {table.participants.length} {table.participants.length === 1 ? "osoba" : table.participants.length < 5 ? "osoby" : "osób"}
        </p>
      </div>

      {table.question && (
        <div className="flex gap-3 rounded-2xl bg-[var(--proj-soft)] p-4">
          <MessageCircleQuestion className="mt-0.5 size-5 shrink-0 text-[var(--proj-text)]" aria-hidden="true" />
          <p className="text-base leading-snug font-medium text-white lg:text-lg">{table.question}</p>
        </div>
      )}

      <ul className="flex flex-col gap-2.5">
        {table.participants.map((p) => (
          <li key={p.display_name} className="flex flex-wrap items-baseline gap-x-2">
            <span className="text-xl leading-tight font-semibold text-white lg:text-2xl">{p.display_name}</span>
            {p.company && <span className="text-sm text-slate-400">{p.company}</span>}
          </li>
        ))}
      </ul>
    </div>
  );
}

// ── Ekrany oczekiwania i końca ────────────────────────────────────────────────

function CenteredMessage({
  icon: Icon,
  title,
  subtitle,
}: {
  icon: LucideIcon;
  title: string;
  subtitle?: string;
}) {
  return (
    <div className="flex flex-1 flex-col items-center justify-center gap-5 text-center">
      <span className="flex size-24 items-center justify-center rounded-full bg-[var(--proj-soft)] text-[var(--proj-text)] ring-1 ring-white/10">
        <Icon className="size-12" aria-hidden="true" />
      </span>
      <p className="text-5xl font-bold text-white lg:text-6xl">{title}</p>
      {subtitle && <p className="text-xl text-slate-400 lg:text-2xl">{subtitle}</p>}
    </div>
  );
}

// ── ProjectorView ─────────────────────────────────────────────────────────────

export function ProjectorView({ state }: { state: MixerLiveState }) {
  const router = useRouter();

  // Auto-refresh co 10 s
  useEffect(() => {
    const id = setInterval(() => router.refresh(), 10_000);
    return () => clearInterval(id);
  }, [router]);

  const { mixerName, mixerStatus, roundsCount, activeRound } = state;
  const isWaiting  = mixerStatus === "draft" || mixerStatus === "generated" || mixerStatus === "locked";
  const isFinished = mixerStatus === "finished";
  const remaining = useRemaining(activeRound?.startedAt ?? null, state.roundMinutes);

  const tableCount = activeRound?.tables.length ?? 0;
  const colClass =
    tableCount <= 2 ? "grid-cols-1 md:grid-cols-2" :
    tableCount <= 4 ? "grid-cols-1 md:grid-cols-2" :
    tableCount <= 6 ? "grid-cols-2 lg:grid-cols-3" :
                      "grid-cols-2 lg:grid-cols-4";

  return (
    <div
      style={projectorAccentStyle(state.primaryColor)}
      className="relative isolate flex min-h-screen flex-col gap-6 overflow-hidden bg-slate-950 p-6 lg:p-10"
    >
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 top-0 -z-10 h-96"
        style={{ background: "radial-gradient(60% 100% at 50% 0%, var(--proj-soft), transparent 75%)" }}
      />

      {/* ── Nagłówek ── */}
      <header className="flex flex-col gap-4">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between sm:gap-6">
          <div className="flex min-w-0 items-center gap-4">
            <span className="flex size-14 shrink-0 items-center justify-center rounded-2xl bg-[var(--proj)] text-white">
              <Handshake className="size-7" aria-hidden="true" />
            </span>
            <div className="min-w-0">
              <p className="truncate text-sm font-semibold uppercase tracking-widest text-[var(--proj-text)]">
                <span>Business Mixer</span>
                {state.eventName && <span> · {state.eventName}</span>}
              </p>
              <h1 className="text-3xl leading-tight font-bold text-white lg:text-5xl">{mixerName}</h1>
            </div>
          </div>

          {activeRound && (
            <div className="flex shrink-0 items-end gap-6 max-sm:justify-between lg:gap-10">
              <div className="flex flex-col sm:items-end">
                <p className="text-xs font-bold uppercase tracking-widest text-slate-400">Runda</p>
                <p className="text-5xl leading-none font-black text-[var(--proj-text)] lg:text-6xl">
                  {activeRound.roundNumber}
                  <span className="text-2xl font-semibold text-slate-500 lg:text-3xl">/{roundsCount}</span>
                </p>
              </div>
              {activeRound.startedAt && (
                <div className="flex flex-col items-end">
                  <p className="text-xs font-bold uppercase tracking-widest text-slate-400">Do końca</p>
                  <Countdown remaining={remaining} />
                </div>
              )}
            </div>
          )}

          {isWaiting && (
            <p className="w-fit shrink-0 rounded-full border border-white/10 px-4 py-2 text-lg font-semibold text-slate-300">
              Oczekiwanie na start
            </p>
          )}
          {isFinished && (
            <p className="w-fit shrink-0 rounded-full border border-white/10 px-4 py-2 text-lg font-semibold text-slate-300">
              Zakończony
            </p>
          )}
        </div>
        {activeRound?.startedAt ? (
          <RoundProgress remaining={remaining} roundMinutes={state.roundMinutes} />
        ) : (
          <div className="h-px bg-white/10" aria-hidden="true" />
        )}
      </header>

      {/* ── Treść ── */}
      {isWaiting && (
        <CenteredMessage icon={Clock} title="Mixer zaraz się rozpocznie" subtitle={mixerName} />
      )}

      {isFinished && (
        <CenteredMessage icon={PartyPopper} title="Mixer zakończony" subtitle="Dziękujemy za udział!" />
      )}

      {activeRound && (
        <div className={`grid gap-5 ${colClass}`}>
          {activeRound.tables.map((table) => (
            <TableCard key={table.tableNumber} table={table} />
          ))}
        </div>
      )}

      {/* ── Stopka ── */}
      <footer className="mt-auto pt-4 text-center text-xs text-slate-600">
        odświeżanie co 10 s
      </footer>
    </div>
  );
}
