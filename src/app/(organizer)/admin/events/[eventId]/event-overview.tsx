import Link from "next/link";
import { CalendarDays, Handshake, Mic, ScanLine, ShoppingBag, Users, type LucideIcon } from "lucide-react";
import { pluralizePl } from "@/lib/format";

export type EventOverviewStats = {
  attendees: number;
  /** Zgłoszenia czekające na akceptację. */
  pending: number;
  checkedIn: number;
  /** Opłacone zamówienia (płatne i bezpłatne). */
  paidOrders: number;
  /** Przychód z opłaconych zamówień, już sformatowany. */
  revenue: string;
  sessions: number;
  speakers: number;
  partners: number;
};

type Tile = { href: string; icon: LucideIcon; value: React.ReactNode; label: string; hint?: string };

/** Kafelki z najważniejszymi liczbami wydarzenia na Pulpicie — każdy prowadzi do swojej sekcji. */
export function EventOverview({ eventId, stats }: { eventId: string; stats: EventOverviewStats }) {
  const base = `/admin/events/${eventId}`;
  const tiles: Tile[] = [
    {
      href: `${base}/attendees`,
      icon: Users,
      value: stats.attendees,
      label: pluralizePl(stats.attendees, ["Uczestnik", "Uczestników", "Uczestników"]),
      hint: stats.pending > 0 ? `${stats.pending} czeka` : undefined,
    },
    {
      href: `${base}/reception`,
      icon: ScanLine,
      value: stats.checkedIn,
      label: "Na miejscu",
      hint: stats.attendees > 0 ? `${Math.round((stats.checkedIn / stats.attendees) * 100)}%` : undefined,
    },
    {
      href: `${base}/tickets?tab=zamowienia`,
      icon: ShoppingBag,
      value: stats.revenue,
      label: "Przychód",
      hint: `${stats.paidOrders} ${pluralizePl(stats.paidOrders, ["zamówienie", "zamówienia", "zamówień"])}`,
    },
    {
      href: `${base}/sessions`,
      icon: CalendarDays,
      value: stats.sessions,
      label: pluralizePl(stats.sessions, ["Sesja", "Sesje", "Sesji"]),
    },
    {
      href: `${base}/speakers`,
      icon: Mic,
      value: stats.speakers,
      label: pluralizePl(stats.speakers, ["Prelegent", "Prelegenci", "Prelegentów"]),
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
      <h2 id="overview-title" className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
        W liczbach
      </h2>
      <ul className="grid grid-cols-2 gap-2 sm:grid-cols-3 sm:gap-3">
        {tiles.map(({ href, icon: Icon, value, label, hint }) => (
          <li key={href}>
            <Link
              href={href}
              className="group flex h-full items-start justify-between gap-2 rounded-2xl border bg-card p-3 shadow-xs transition-colors hover:border-primary/40 focus-visible:outline-2 focus-visible:outline-ring sm:p-4"
            >
              <span className="flex min-w-0 flex-col gap-1">
                <span className="truncate text-xl font-bold tabular-nums leading-tight sm:text-2xl">{value}</span>
                <span className="flex min-w-0 flex-wrap items-baseline gap-x-1.5 text-sm text-muted-foreground group-hover:text-foreground">
                  <span className="truncate">{label}</span>
                  {hint && <span className="text-xs font-medium text-primary">{hint}</span>}
                </span>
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
