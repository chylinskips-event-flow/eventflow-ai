import type { DailyPoint } from "@/lib/page-visits-core";

const dayFmt = new Intl.DateTimeFormat("pl-PL", { day: "numeric", month: "short", timeZone: "UTC" });
const fullFmt = new Intl.DateTimeFormat("pl-PL", { weekday: "short", day: "numeric", month: "long", timeZone: "UTC" });
const label = (day: string, fmt = dayFmt) => fmt.format(new Date(`${day}T12:00:00Z`));

/** „Ładna” górna granica osi (1, 2, 5 × 10ⁿ). */
function niceMax(value: number) {
  if (value <= 4) return 4;
  const pow = 10 ** Math.floor(Math.log10(value));
  const step = [1, 2, 5, 10].find((m) => m * pow >= value)!;
  return step * pow;
}

/**
 * Słupki dzienne jednej miary (jedna seria — bez legendy, nazwa w tytule). Podpowiedź po najechaniu
 * lub fokusie pokazuje wszystkie miary dnia; tabela z tymi samymi danymi jest pod wykresem.
 */
export function DailyChart({
  data,
  metric,
  title,
  unit,
}: {
  data: DailyPoint[];
  metric: "visitors" | "registrations";
  title: string;
  unit: string;
}) {
  const max = niceMax(Math.max(0, ...data.map((d) => d[metric])));
  const ticks = [max, max / 2, 0];
  const labelEvery = Math.max(1, Math.ceil(data.length / 6));

  return (
    <figure className="flex flex-col gap-3">
      <figcaption className="text-sm font-semibold">{title}</figcaption>
      <div className="flex gap-2">
        {/* Oś Y: trzy recesywne podziałki. */}
        <div className="flex h-40 w-8 shrink-0 flex-col justify-between text-right text-[11px] leading-none text-muted-foreground tabular-nums" aria-hidden="true">
          {ticks.map((t) => (
            <span key={t}>{Number.isInteger(t) ? t : t.toFixed(1)}</span>
          ))}
        </div>
        <div className="relative min-w-0 flex-1">
          <div className="pointer-events-none absolute inset-x-0 top-0 h-40" aria-hidden="true">
            {ticks.map((t, i) => (
              <div key={t} className="absolute inset-x-0 border-t border-border/70" style={{ top: `${(i / 2) * 100}%` }} />
            ))}
          </div>
          <ol className="relative flex h-40 items-end gap-[2px]" aria-label={`${title}: ${data.length} dni`}>
            {data.map((d) => {
              const value = d[metric];
              const height = value > 0 ? Math.max(3, (value / max) * 100) : 0;
              return (
                <li key={d.day} className="group relative flex h-full min-w-0 flex-1 items-end">
                  {/* Obszar najechania na całą wysokość kolumny (większy niż sam słupek). */}
                  <span
                    tabIndex={0}
                    className="absolute inset-0 rounded-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    aria-label={`${label(d.day, fullFmt)}: ${value} ${unit}`}
                  />
                  <span
                    className="pointer-events-none w-full rounded-t-[4px] bg-primary transition-opacity group-hover:opacity-80"
                    style={{ height: `${height}%` }}
                  />
                  <span
                    role="tooltip"
                    className="pointer-events-none absolute bottom-full left-1/2 z-10 mb-2 hidden w-max -translate-x-1/2 rounded-lg border bg-popover px-2.5 py-1.5 text-xs text-popover-foreground shadow-md group-focus-within:block group-hover:block"
                  >
                    <span className="block font-semibold">{label(d.day, fullFmt)}</span>
                    <span className="block tabular-nums">Odwiedzający: {d.visitors}</span>
                    <span className="block tabular-nums">Odsłony: {d.views}</span>
                    <span className="block tabular-nums">Rejestracje: {d.registrations}</span>
                  </span>
                </li>
              );
            })}
          </ol>
          <div className="mt-1.5 flex gap-[2px] text-[11px] text-muted-foreground" aria-hidden="true">
            {data.map((d, i) => (
              <span key={d.day} className="min-w-0 flex-1 overflow-visible whitespace-nowrap">
                {i % labelEvery === 0 ? label(d.day) : ""}
              </span>
            ))}
          </div>
        </div>
      </div>
    </figure>
  );
}
