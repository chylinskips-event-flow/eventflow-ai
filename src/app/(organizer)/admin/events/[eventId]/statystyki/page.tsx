import Link from "next/link";
import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { Eye, Info, MousePointerClick, Percent, TrendingUp, Users } from "lucide-react";
import { getOwnEvent } from "@/lib/events";
import { getVisitStats } from "@/lib/page-visits";
import {
  conversionRate,
  DEVICE_LABELS,
  fillDays,
  PAGE_LABELS,
  parseRange,
  sourceLabel,
  STATS_RANGES,
} from "@/lib/page-visits-core";
import { buildEventApexUrl } from "@/lib/event-url";
import { getOrigin } from "@/lib/request-origin";
import { PageShell } from "@/components/page-shell";
import { cn } from "@/lib/utils";
import { DailyChart } from "./daily-chart";

export const metadata = { title: "Statystyki strony" };

const fmt = new Intl.NumberFormat("pl-PL");
const pct = (value: number | null) => (value == null ? "—" : `${value.toLocaleString("pl-PL")}%`);

function dayIn(tz: string, date: Date) {
  return new Intl.DateTimeFormat("sv-SE", { timeZone: tz }).format(date);
}

export default async function EventStatsPage({
  params,
  searchParams,
}: {
  params: Promise<{ eventId: string }>;
  searchParams: Promise<{ zakres?: string }>;
}) {
  const [{ eventId }, { zakres }] = await Promise.all([params, searchParams]);
  const event = await getOwnEvent(eventId);
  if (!event) notFound();

  const range = parseRange(zakres);
  const tz = event.timezone || "Europe/Warsaw";
  const now = new Date();
  const fromDay = dayIn(tz, new Date(now.getTime() - (range.days - 1) * 86_400_000));
  // Początek pierwszego dnia z zapasem — dni i tak liczy baza w strefie wydarzenia.
  const since = new Date(now.getTime() - range.days * 86_400_000);
  const [stats, origin] = await Promise.all([getVisitStats(event.id, since, tz), headers().then(getOrigin)]);
  const daily = fillDays(stats.daily, fromDay, dayIn(tz, now));
  const base = `/admin/events/${event.id}/statystyki`;
  const eventUrl = buildEventApexUrl(event.slug, origin);
  const draft = event.status === "draft";

  const tiles = [
    { icon: Users, label: "Odwiedzający", value: fmt.format(stats.visitors) },
    { icon: Eye, label: "Odsłony", value: fmt.format(stats.views) },
    { icon: MousePointerClick, label: "Rejestracje ze strony", value: fmt.format(stats.registrations) },
    { icon: Percent, label: "Konwersja", value: pct(conversionRate(stats.registrations, stats.visitors)) },
  ];
  const maxSource = Math.max(1, ...stats.sources.map((s) => s.visitors));
  const deviceTotal = stats.devices.reduce((sum, d) => sum + d.visitors, 0);
  const maxPage = Math.max(1, ...stats.pages.map((p) => p.views));

  return (
    <PageShell
      icon={TrendingUp}
      title="Statystyki strony"
      description="Kto odwiedza stronę wydarzenia, skąd przychodzi i ile osób się rejestruje."
    >
      <nav aria-label="Zakres" className="flex w-fit gap-1 rounded-xl border bg-card p-1">
        {STATS_RANGES.map((r) => (
          <Link
            key={r.key}
            href={`${base}?zakres=${r.key}`}
            aria-current={r.key === range.key ? "page" : undefined}
            className={cn(
              "rounded-lg px-3 py-1.5 text-sm font-medium transition-colors",
              r.key === range.key ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:bg-muted hover:text-foreground",
            )}
          >
            {r.label}
          </Link>
        ))}
      </nav>

      <ul className="grid grid-cols-2 gap-2 sm:grid-cols-4 sm:gap-3">
        {tiles.map(({ icon: Icon, value, label }) => (
          <li key={label} className="flex items-start justify-between gap-2 rounded-2xl border bg-card p-3 shadow-xs sm:p-4">
            <span className="flex min-w-0 flex-col gap-1">
              <span className="truncate text-xl leading-tight font-bold tabular-nums sm:text-2xl">{value}</span>
              <span className="text-sm text-muted-foreground">{label}</span>
            </span>
            <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
              <Icon className="size-4" aria-hidden="true" />
            </span>
          </li>
        ))}
      </ul>

      {stats.views === 0 ? (
        <section className="flex flex-col gap-3 rounded-2xl border bg-card p-5 text-sm shadow-xs">
          <h2 className="text-base font-semibold">Brak odwiedzin w tym okresie</h2>
          <p className="text-muted-foreground">
            {draft
              ? "Wydarzenie jest szkicem. Liczymy odwiedziny opublikowanej strony, więc dane pojawią się po publikacji."
              : "Gdy ktoś otworzy stronę wydarzenia, odwiedziny pojawią się tutaj w ciągu kilku sekund."}
          </p>
          <UtmTip url={eventUrl} />
        </section>
      ) : (
        <>
          <section className="flex flex-col gap-6 rounded-2xl border bg-card p-4 shadow-xs sm:p-5">
            <DailyChart data={daily} metric="visitors" title="Odwiedzający dziennie" unit="odwiedzających" />
            <DailyChart data={daily} metric="registrations" title="Rejestracje ze strony dziennie" unit="rejestracji" />
            <details className="text-sm">
              <summary className="cursor-pointer font-medium text-muted-foreground hover:text-foreground">Pokaż tabelę</summary>
              <div className="mt-3 max-h-80 overflow-auto rounded-xl border">
                <table className="w-full text-left text-sm tabular-nums">
                  <thead className="sticky top-0 bg-muted text-xs text-muted-foreground">
                    <tr>
                      <th className="px-3 py-2 font-medium">Dzień</th>
                      <th className="px-3 py-2 text-right font-medium">Odwiedzający</th>
                      <th className="px-3 py-2 text-right font-medium">Odsłony</th>
                      <th className="px-3 py-2 text-right font-medium">Rejestracje</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y">
                    {[...daily].reverse().map((d) => (
                      <tr key={d.day}>
                        <td className="px-3 py-1.5">{d.day}</td>
                        <td className="px-3 py-1.5 text-right">{d.visitors}</td>
                        <td className="px-3 py-1.5 text-right">{d.views}</td>
                        <td className="px-3 py-1.5 text-right">{d.registrations}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </details>
          </section>

          <section className="flex flex-col gap-3 rounded-2xl border bg-card p-4 shadow-xs sm:p-5" aria-labelledby="sources-title">
            <h2 id="sources-title" className="text-base font-semibold">
              Skąd przychodzą
            </h2>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[28rem] text-left text-sm">
                <thead className="text-xs text-muted-foreground">
                  <tr>
                    <th className="py-2 pr-3 font-medium">Źródło</th>
                    <th className="w-2/5 py-2 pr-3 font-medium">Odwiedzający</th>
                    <th className="py-2 pr-3 text-right font-medium">Rejestracje</th>
                    <th className="py-2 text-right font-medium">Konwersja</th>
                  </tr>
                </thead>
                <tbody className="divide-y tabular-nums">
                  {stats.sources.map((s) => (
                    <tr key={s.source}>
                      <td className="py-2 pr-3 font-medium break-all">{sourceLabel(s.source)}</td>
                      <td className="py-2 pr-3">
                        <span className="flex items-center gap-2">
                          <span className="h-2 rounded-r-[4px] bg-primary" style={{ width: `${Math.max(2, (s.visitors / maxSource) * 100)}%` }} aria-hidden="true" />
                          <span>{fmt.format(s.visitors)}</span>
                        </span>
                      </td>
                      <td className="py-2 pr-3 text-right">{fmt.format(s.registrations)}</td>
                      <td className="py-2 text-right">{pct(conversionRate(s.registrations, s.visitors))}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {stats.campaigns.length > 0 && (
              <div className="flex flex-col gap-2 border-t pt-3">
                <h3 className="text-sm font-semibold">Kampanie (utm_campaign)</h3>
                <ul className="flex flex-col gap-1 text-sm">
                  {stats.campaigns.map((c) => (
                    <li key={`${c.campaign}-${c.source}`} className="flex justify-between gap-3">
                      <span className="min-w-0 break-all">
                        {c.campaign} <span className="text-muted-foreground">· {sourceLabel(c.source)}</span>
                      </span>
                      <span className="shrink-0 tabular-nums">{fmt.format(c.visitors)}</span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </section>

          <div className="grid gap-4 lg:grid-cols-2">
            <section className="flex flex-col gap-3 rounded-2xl border bg-card p-4 shadow-xs sm:p-5" aria-labelledby="pages-title">
              <h2 id="pages-title" className="text-base font-semibold">
                Najczęściej oglądane
              </h2>
              <ul className="flex flex-col gap-2 text-sm">
                {stats.pages.map((p) => (
                  <li key={p.page} className="flex flex-col gap-1">
                    <span className="flex justify-between gap-3">
                      <span>{PAGE_LABELS[p.page] ?? p.page}</span>
                      <span className="tabular-nums">{fmt.format(p.views)}</span>
                    </span>
                    <span className="h-1.5 rounded-full bg-muted" aria-hidden="true">
                      <span className="block h-full rounded-full bg-primary" style={{ width: `${(p.views / maxPage) * 100}%` }} />
                    </span>
                  </li>
                ))}
              </ul>
            </section>
            <section className="flex flex-col gap-3 rounded-2xl border bg-card p-4 shadow-xs sm:p-5" aria-labelledby="devices-title">
              <h2 id="devices-title" className="text-base font-semibold">
                Urządzenia
              </h2>
              <ul className="flex flex-col gap-2 text-sm">
                {stats.devices.map((d) => {
                  const share = deviceTotal ? Math.round((d.visitors / deviceTotal) * 100) : 0;
                  return (
                    <li key={d.device} className="flex flex-col gap-1">
                      <span className="flex justify-between gap-3">
                        <span>{DEVICE_LABELS[d.device]}</span>
                        <span className="tabular-nums">
                          {share}% <span className="text-muted-foreground">({fmt.format(d.visitors)})</span>
                        </span>
                      </span>
                      <span className="h-1.5 rounded-full bg-muted" aria-hidden="true">
                        <span className="block h-full rounded-full bg-primary" style={{ width: `${share}%` }} />
                      </span>
                    </li>
                  );
                })}
              </ul>
            </section>
          </div>

          <section className="rounded-2xl border bg-card p-4 text-sm shadow-xs sm:p-5">
            <UtmTip url={eventUrl} />
          </section>
        </>
      )}

      <p className="flex items-start gap-2 text-xs text-muted-foreground">
        <Info className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
        Liczymy bez ciasteczek i bez zewnętrznych skryptów: nie zapisujemy adresów IP, a odwiedzającego rozpoznajemy tylko w
        obrębie jednego dnia. Pomijamy roboty, Twój podgląd strony i przeglądarki z włączonym „Do Not Track”. Rejestracje
        przypisujemy do źródła odwiedzin z tego samego dnia.
      </p>
    </PageShell>
  );
}

function UtmTip({ url }: { url: string }) {
  const example = `${url}?utm_source=newsletter&utm_campaign=zapowiedz`;
  return (
    <div className="flex flex-col gap-1.5">
      <h3 className="text-sm font-semibold">Sprawdź, które kanały działają</h3>
      <p className="text-muted-foreground">
        Do linku w mailu, poście albo reklamie dopisz parametry UTM. Odwiedziny i rejestracje z tego linku zobaczysz tu
        osobno, np.:
      </p>
      <code className="break-all rounded-lg bg-muted px-2.5 py-1.5 text-xs">{example}</code>
    </div>
  );
}
