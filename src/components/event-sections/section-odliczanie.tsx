"use client";

import { SectionTitle } from "./accent-text";

import { useEffect, useState } from "react";
import type { OdliczanieContent } from "@/lib/event-sections";
import { pluralizePl } from "@/lib/format";

type Parts = { days: number; hours: number; minutes: number };

/** Pozostały czas do startu; null = już się zaczęło. */
export function countdownParts(startsAt: number, now: number): Parts | null {
  const diff = startsAt - now;
  if (diff <= 0) return null;
  const minutesTotal = Math.ceil(diff / 60_000);
  return {
    days: Math.floor(minutesTotal / 1440),
    hours: Math.floor((minutesTotal % 1440) / 60),
    minutes: minutesTotal % 60,
  };
}

/**
 * Odliczanie do początku wydarzenia. Liczone dopiero w przeglądarce (bez rozjazdu z HTML z serwera),
 * odświeżane co 30 s. W trakcie: „Trwa teraz”; po końcu sekcja znika.
 */
export function SectionOdliczanie({
  content,
  eyebrow,
  startsAt,
  endsAt,
}: {
  eyebrow?: string;
  content: OdliczanieContent;
  startsAt: string | null;
  endsAt: string | null;
}) {
  const [now, setNow] = useState<number | null>(null);

  useEffect(() => {
    const tick = () => setNow(Date.now());
    const frame = window.requestAnimationFrame(tick);
    const id = window.setInterval(tick, 30_000);
    return () => {
      window.cancelAnimationFrame(frame);
      window.clearInterval(id);
    };
  }, []);

  if (!startsAt) return null;
  const start = new Date(startsAt).getTime();
  const end = endsAt ? new Date(endsAt).getTime() : start;
  if (now !== null && now >= end && now >= start) return null;
  const parts = now === null ? null : countdownParts(start, now);
  const live = now !== null && !parts;

  const forms: [string, string, string][] = [
    ["dzień", "dni", "dni"],
    ["godzina", "godziny", "godzin"],
    ["minuta", "minuty", "minut"],
  ];
  const values = parts ? [parts.days, parts.hours, parts.minutes] : null;

  return (
    <section className="mx-auto w-full max-w-4xl px-4 py-10">
      <div data-ev-card="" className="flex flex-col items-center gap-4 rounded-2xl border bg-card px-4 py-8 text-center shadow-xs">
        {!live && <SectionTitle heading={content.heading} eyebrow={eyebrow} className="text-lg font-semibold" wrapperClassName="items-center" />}
        {live ? (
          <p className="text-2xl font-bold text-primary">Trwa teraz</p>
        ) : (
          <div className="flex gap-3 sm:gap-6" role="timer" aria-live="off">
            {forms.map((f, i) => (
              <div key={f[2]} className="flex min-w-20 flex-col items-center rounded-xl bg-muted/60 px-3 py-3">
                <span className="text-3xl font-bold tabular-nums sm:text-4xl">{values ? values[i] : "–"}</span>
                <span className="text-xs text-muted-foreground">{values ? pluralizePl(values[i], f) : f[2]}</span>
              </div>
            ))}
          </div>
        )}
        {content.text && <p className="text-sm text-muted-foreground">{content.text}</p>}
      </div>
    </section>
  );
}
