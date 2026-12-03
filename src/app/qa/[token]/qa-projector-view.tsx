"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { BarChart3, MessagesSquare } from "lucide-react";
import type { QaProjectorState } from "@/lib/engagement";
import { projectorAccentStyle } from "@/lib/projector-theme";

const REFRESH_MS = 5_000;

export function QaProjectorView({
  state,
  joinUrl,
  qrDataUrl,
}: {
  state: QaProjectorState;
  joinUrl: string;
  qrDataUrl: string;
}) {
  const router = useRouter();
  useEffect(() => {
    const id = setInterval(() => router.refresh(), REFRESH_MS);
    return () => clearInterval(id);
  }, [router]);

  const { selected, questions, poll } = state;
  const displayUrl = joinUrl.replace(/^https?:\/\//, "");

  return (
    <div
      style={projectorAccentStyle(state.primaryColor)}
      className="relative isolate flex min-h-screen flex-col gap-6 overflow-hidden bg-slate-950 p-6 text-white lg:p-10"
    >
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 top-0 -z-10 h-96"
        style={{ background: "radial-gradient(60% 100% at 50% 0%, var(--proj-soft), transparent 75%)" }}
      />
      <header className="flex items-center justify-between gap-6 border-b border-white/10 pb-6">
        <div className="flex min-w-0 items-center gap-4">
          <span className="flex size-14 shrink-0 items-center justify-center rounded-2xl bg-[var(--proj)] text-white max-sm:hidden">
            <MessagesSquare className="size-7" aria-hidden="true" />
          </span>
          <div className="min-w-0">
            <p className="truncate text-sm font-semibold uppercase tracking-widest text-[var(--proj-text)]">
              Pytania · {state.eventName}
              {state.room ? ` · ${state.room}` : ""}
            </p>
            <h1 className="text-3xl leading-tight font-bold lg:text-5xl">{state.sessionTitle}</h1>
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-4 rounded-3xl border border-white/10 bg-white/[0.04] p-3 pl-5">
          <div className="hidden text-right sm:block">
            <p className="text-lg font-semibold text-white">Zadaj pytanie</p>
            <p className="text-sm text-slate-400">Zeskanuj kod telefonem</p>
            <p className="mt-1 max-w-[240px] break-all text-xs text-slate-500">{displayUrl}</p>
          </div>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={qrDataUrl}
            alt="Kod QR do pytań w tej sesji"
            width={160}
            height={160}
            className="size-24 rounded-2xl bg-white p-1.5 lg:size-36"
          />
        </div>
      </header>

      <div className={poll ? "grid flex-1 gap-6 lg:grid-cols-[3fr_2fr]" : "flex flex-1 flex-col gap-6"}>
        <section className="flex flex-col gap-4">
          {selected && (
            <div className="rounded-3xl border-2 border-[var(--proj-text)] bg-[var(--proj-soft)] p-6 lg:p-8">
              <p className="mb-3 inline-flex items-center gap-2 text-sm font-bold uppercase tracking-widest text-[var(--proj-text)]">
                <span className="size-2.5 animate-pulse rounded-full bg-[var(--proj-text)]" aria-hidden="true" />
                Teraz omawiane
              </p>
              <p className="text-3xl leading-snug font-semibold lg:text-5xl">{selected.content}</p>
              <p className="mt-4 text-lg text-slate-300">
                {selected.author ?? "Anonim"}
                {selected.target ? ` → ${selected.target}` : ""} · {selected.vote_count} głosów
              </p>
            </div>
          )}

          {questions.length === 0 && !selected ? (
            <div className="flex flex-1 flex-col items-center justify-center gap-5 text-center">
              <span className="flex size-24 items-center justify-center rounded-full bg-[var(--proj-soft)] text-[var(--proj-text)] ring-1 ring-white/10">
                <MessagesSquare className="size-12" aria-hidden="true" />
              </span>
              <p className="text-5xl font-bold">Czekamy na pytania</p>
              <p className="text-xl text-slate-400">Zeskanuj kod QR i zadaj pytanie prelegentowi.</p>
            </div>
          ) : (
            <ol className="flex flex-col gap-3">
              {questions.map((q) => (
                <li
                  key={q.id}
                  className="flex items-start gap-4 rounded-2xl border border-white/10 bg-white/[0.04] p-4 lg:p-5"
                >
                  <span className="flex w-16 shrink-0 flex-col items-center rounded-xl bg-white/[0.06] py-2 text-3xl font-bold tabular-nums text-[var(--proj-text)]">
                    {q.vote_count}
                    <span className="text-[10px] font-medium uppercase tracking-wider text-slate-400">głosy</span>
                  </span>
                  <div className="min-w-0">
                    <p className="text-xl leading-snug lg:text-3xl">{q.content}</p>
                    <p className="mt-1.5 text-base text-slate-400">
                      {q.author ?? "Anonim"}
                      {q.target && <span className="text-[var(--proj-text)]"> → {q.target}</span>}
                    </p>
                  </div>
                </li>
              ))}
            </ol>
          )}
        </section>

        {poll && (
          <section className="flex flex-col gap-5 self-start rounded-3xl border border-white/10 bg-white/[0.04] p-6 lg:p-8">
            <p className="inline-flex items-center gap-2 text-sm font-bold uppercase tracking-widest text-[var(--proj-text)]">
              <BarChart3 className="size-4" aria-hidden="true" />
              Ankieta
            </p>
            <p className="text-2xl leading-snug font-semibold lg:text-3xl">{poll.question}</p>
            <ul className="flex flex-col gap-3">
              {poll.results.map((o) => (
                <li key={o.id} className="relative overflow-hidden rounded-xl bg-white/[0.06] px-4 py-3.5">
                  <span
                    aria-hidden
                    className="absolute inset-y-0 left-0 bg-[var(--proj)] opacity-70 transition-all duration-700"
                    style={{ width: `${o.percent}%` }}
                  />
                  <span className="relative flex justify-between gap-4 text-xl">
                    <span>{o.label}</span>
                    <span className="font-semibold tabular-nums">{o.percent}%</span>
                  </span>
                </li>
              ))}
            </ul>
            <p className="text-base text-slate-400">{poll.total} głosów</p>
          </section>
        )}
      </div>
    </div>
  );
}
