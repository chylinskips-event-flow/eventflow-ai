import Link from "next/link";
import { CalendarDays, Handshake, ScanLine, Users, type LucideIcon } from "lucide-react";
import { pluralizePl } from "@/lib/format";

export type EventOverviewStats = {
  attendees: number;
  checkedIn: number;
  sessions: number;
  partners: number;
};

/** Kafelki z najważniejszymi liczbami wydarzenia na górze Ustawień — każdy prowadzi do swojej sekcji. */
export function EventOverview({
  eventId,
  stats,
  timing,
}: {
  eventId: string;
  stats: EventOverviewStats;
  /** „Za 8 dni”, „Dziś”, „Trwa teraz”… — null dla szkicu albo braku terminu. */
  timing: string | null;
}) {
  const base = `/admin/events/${eventId}`;
  const tiles: { href: string; icon: LucideIcon; value: number; label: string; hint?: string }[] = [
    {
      href: `${base}/attendees`,
      icon: Users,
      value: stats.attendees,
      label: pluralizePl(stats.attendees, ["Uczestnik", "Uczestników", "Uczestników"]),
    },
    {
      href: `${base}/reception`,
      icon: ScanLine,
      value: stats.checkedIn,
      label: "Na miejscu",
      hint: stats.attendees > 0 ? `${Math.round((stats.checkedIn / stats.attendees) * 100)}%` : undefined,
    },
    {
      href: `${base}/sessions`,
      icon: CalendarDays,
      value: stats.sessions,
      label: pluralizePl(stats.sessions, ["Sesja", "Sesje", "Sesji"]),
    },
    {
      href: `${base}/partners`,
      icon: Handshake,
      value: stats.partners,
      label: pluralizePl(stats.partners, ["Partner", "Partnerzy", "Partnerów"]),
    },
  ];

  return (
    <section aria-labelledby="overview-title" className="flex flex-col gap-3">
      <div className="flex items-center justify-between gap-3">
        <h2 id="overview-title" className="text-sm font-semibold uppercase tracking-wide text-muted-foreground">
          Przegląd
        </h2>
        {timing && (
          <span className="rounded-full bg-primary/10 px-2.5 py-0.5 text-xs font-semibold text-primary">{timing}</span>
        )}
      </div>
      <ul className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {tiles.map(({ href, icon: Icon, value, label, hint }) => (
          <li key={href}>
            <Link
              href={href}
              className="group flex h-full items-start justify-between gap-2 rounded-2xl border bg-card p-3 shadow-sm transition-colors hover:border-primary/40 focus-visible:outline-2 focus-visible:outline-ring sm:p-4"
            >
              <span className="flex min-w-0 flex-col gap-1">
                <span className="flex items-baseline gap-1.5">
                  <span className="text-2xl font-bold tabular-nums leading-none">{value}</span>
                  {hint && <span className="text-xs font-medium text-muted-foreground">{hint}</span>}
                </span>
                <span className="truncate text-sm text-muted-foreground group-hover:text-foreground">{label}</span>
              </span>
              <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
                <Icon className="size-4" aria-hidden="true" />
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
