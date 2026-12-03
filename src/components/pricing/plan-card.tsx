import { CalendarDays, Check, Percent, TriangleAlert, Users, type LucideIcon } from "lucide-react";
import { pluralizePl } from "@/lib/format";
import { PLAN_CATALOG, formatPlanPrice } from "@/lib/plan-catalog";
import type { PublicPlan } from "@/lib/plans-public";
import { cn } from "@/lib/utils";
import { Badge } from "@/components/ui/badge";

export function formatPct(value: number) {
  return `${new Intl.NumberFormat("pl-PL", { maximumFractionDigits: 2 }).format(value)}%`;
}

/** Limity pakietu w krótkiej formie — kafelki na karcie. */
export function planLimits(plan: PublicPlan): { icon: LucideIcon; text: string }[] {
  const attendees = plan.limits?.max_attendees_per_event;
  const events = plan.limits?.max_events;
  const commission = plan.limits?.ticket_commission_pct;
  return [
    {
      icon: Users,
      text: attendees == null ? "Uczestnicy bez limitu" : `Do ${attendees} uczestników na wydarzenie`,
    },
    {
      icon: CalendarDays,
      text:
        events == null
          ? "Wydarzenia bez limitu"
          : `Do ${events} ${pluralizePl(events, ["aktywnego wydarzenia", "aktywnych wydarzeń", "aktywnych wydarzeń"])}`,
    },
    {
      icon: Percent,
      text:
        commission == null
          ? "Prowizja od biletów ustalana indywidualnie"
          : commission === 0
            ? "Bez prowizji od biletów"
            : `Prowizja od biletów ${formatPct(commission)}`,
    },
  ];
}

/**
 * Karta pakietu (cennik publiczny i panel organizatora): cena, limity, funkcje dodane względem
 * tańszego pakietu, ostrzeżenia i miejsce na przyciski.
 */
export function PlanCard({
  plan,
  previous,
  badge,
  emphasized,
  warnings = [],
  children,
}: {
  plan: PublicPlan;
  /** Tańszy pakiet — karta pokazuje tylko to, czego w nim nie ma. */
  previous: PublicPlan | null;
  badge?: string | null;
  /** Obramowanie w kolorze marki (aktualny lub wybrany pakiet). */
  emphasized?: boolean;
  warnings?: string[];
  children?: React.ReactNode;
}) {
  const added = PLAN_CATALOG.flatMap((g) => g.features).filter(
    (f) => plan.features?.[f.key] && !(previous?.features?.[f.key] ?? false),
  );
  const price = formatPlanPrice(plan);
  return (
    <li
      aria-current={emphasized ? "true" : undefined}
      className={cn(
        "relative flex flex-col gap-4 rounded-2xl border bg-card p-5 shadow-sm",
        emphasized && "border-primary ring-2 ring-primary/20",
      )}
    >
      <div className="flex flex-col gap-1">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-base font-semibold">{plan.name}</h3>
          {badge && <Badge variant="indigo">{badge}</Badge>}
        </div>
        <p className="text-2xl font-bold tracking-tight">{price.amount}</p>
        {price.unit && <p className="text-xs text-muted-foreground">{price.unit}</p>}
      </div>

      <ul className="flex flex-col gap-2 rounded-xl bg-muted/50 p-3 text-sm">
        {planLimits(plan).map(({ icon: Icon, text }) => (
          <li key={text} className="flex items-start gap-2">
            <Icon className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
            {text}
          </li>
        ))}
      </ul>

      {added.length > 0 && (
        <div className="flex flex-col gap-2">
          <p className="text-xs font-medium text-muted-foreground">
            {previous ? `Wszystko z ${previous.name}, a także:` : "Zawiera:"}
          </p>
          <ul className="flex flex-col gap-1.5 text-sm">
            {added.map((f) => (
              <li key={f.key} className="flex gap-2">
                <Check
                  className={cn("mt-0.5 size-4 shrink-0", f.ready ? "text-primary" : "text-muted-foreground")}
                  aria-hidden="true"
                />
                <span>
                  {f.title}
                  {!f.ready && (
                    <Badge variant="outline" className="ml-1.5 align-middle text-[11px]">
                      Wkrótce
                    </Badge>
                  )}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}

      {warnings.length > 0 && (
        <ul className="flex flex-col gap-1.5 rounded-xl border border-amber-300 bg-amber-50 p-3 text-xs text-amber-900 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-200">
          {warnings.map((w) => (
            <li key={w} className="flex gap-1.5">
              <TriangleAlert className="mt-px size-3.5 shrink-0" aria-hidden="true" />
              {w}
            </li>
          ))}
        </ul>
      )}

      {children && <div className="mt-auto flex flex-col gap-2 pt-1">{children}</div>}
    </li>
  );
}
