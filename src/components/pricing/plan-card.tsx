import { CalendarDays, Check, Percent, TriangleAlert, Users, type LucideIcon } from "lucide-react";
import { pluralizePl } from "@/lib/format";
import { PLAN_CATALOG, formatPlanPrice } from "@/lib/plan-catalog";
import type { PublicPlan } from "@/lib/plans-public";
import { cn } from "@/lib/utils";
import { Badge } from "@/components/ui/badge";
import { planTheme } from "./plan-theme";

export function formatPct(value: number) {
  return `${new Intl.NumberFormat("pl-PL", { maximumFractionDigits: 2 }).format(value)}%`;
}

/** Limity pakietu w krótkiej formie (np. skrót cennika na stronie głównej). */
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

/** Limity jako pary „etykieta — wartość” z krótkimi wartościami (bez łamania linii). */
function limitRows(plan: PublicPlan): { icon: LucideIcon; label: string; hint: string; value: string }[] {
  const attendees = plan.limits?.max_attendees_per_event;
  const events = plan.limits?.max_events;
  const commission = plan.limits?.ticket_commission_pct;
  return [
    { icon: Users, label: "Uczestnicy", hint: "na wydarzenie", value: attendees == null ? "bez limitu" : `do ${attendees}` },
    { icon: CalendarDays, label: "Wydarzenia", hint: "aktywne naraz", value: events == null ? "bez limitu" : `do ${events}` },
    {
      icon: Percent,
      label: "Prowizja",
      hint: "od sprzedanych biletów",
      value: commission == null ? "indywidualnie" : commission === 0 ? "0%" : formatPct(commission),
    },
  ];
}

/**
 * Karta pakietu (cennik publiczny i panel organizatora): kolor i ikona pakietu, opis „dla kogo”,
 * cena, limity, funkcje dodane względem tańszego pakietu, ostrzeżenia i miejsce na przyciski.
 * Stały układ sekcji — karty w rzędzie mają wyrównane ceny, limity i listy.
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
  const theme = planTheme(plan.key);
  const added = PLAN_CATALOG.flatMap((g) => g.features).filter(
    (f) => plan.features?.[f.key] && !(previous?.features?.[f.key] ?? false),
  );
  const price = formatPlanPrice(plan);
  return (
    <li
      aria-current={emphasized ? "true" : undefined}
      className={cn(
        "relative flex flex-col overflow-hidden rounded-2xl border bg-card shadow-sm",
        emphasized && "border-primary ring-2 ring-primary/20",
      )}
    >
      <div className={cn("h-1.5", theme.bar)} aria-hidden="true" />
      <div className="flex flex-1 flex-col gap-5 p-5 sm:p-6">
        <div className="flex items-start gap-3">
          <span className={cn("flex size-10 shrink-0 items-center justify-center rounded-xl", theme.tile)}>
            <theme.icon className="size-5" aria-hidden="true" />
          </span>
          <div className="min-w-0 flex-1">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-lg font-semibold">{plan.name}</h3>
              {badge && <Badge variant="indigo">{badge}</Badge>}
            </div>
            {/* Zawsze dwie linie miejsca — cena i limity w rzędzie kart zaczynają się na tej samej wysokości. */}
            <p className="line-clamp-2 min-h-8 text-xs leading-4 text-muted-foreground">{theme.tagline}</p>
          </div>
        </div>

        <div className="flex min-h-[3.75rem] flex-col justify-end">
          <p className="text-3xl leading-none font-bold tracking-tight">{price.amount}</p>
          <p className="mt-1.5 text-xs text-muted-foreground">{price.unit ?? " "}</p>
        </div>

        <dl className="flex flex-col divide-y rounded-xl border text-sm">
          {limitRows(plan).map(({ icon: Icon, label, hint, value }) => (
            <div key={label} className="flex items-center justify-between gap-3 px-3 py-2" title={`${label} ${hint}`}>
              <dt className="flex min-w-0 items-center gap-2 text-muted-foreground">
                <Icon className="size-4 shrink-0" aria-hidden="true" />
                <span className="truncate">
                  {label}
                  <span className="sr-only"> {hint}</span>
                </span>
              </dt>
              <dd className="shrink-0 font-semibold tabular-nums">{value}</dd>
            </div>
          ))}
        </dl>

        {added.length > 0 && (
          <div className="flex flex-col gap-2.5">
            <p className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">
              {previous ? `Wszystko z ${previous.name}, a także` : "W pakiecie"}
            </p>
            <ul className="flex flex-col gap-2 text-sm">
              {added.map((f) => (
                <li key={f.key} className="flex items-center gap-2">
                  <Check
                    className={cn("size-4 shrink-0", f.ready ? theme.check : "text-muted-foreground/50")}
                    aria-hidden="true"
                  />
                  <span className={cn("min-w-0 flex-1 truncate", !f.ready && "text-muted-foreground")} title={f.title}>
                    {f.short}
                  </span>
                  {!f.ready && (
                    <Badge variant="outline" className="shrink-0 text-[10px]">
                      Wkrótce
                    </Badge>
                  )}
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
      </div>
    </li>
  );
}

/** Klasy przycisku wyboru w kolorze pakietu (do `className` przycisku). */
export function planButtonClass(key: string): string {
  return planTheme(key).button;
}
