import { Check, Minus } from "lucide-react";
import { ALWAYS_INCLUDED, PLAN_CATALOG, formatPlanPrice, type CatalogGroup } from "@/lib/plan-catalog";
import type { PublicPlan } from "@/lib/plans-public";
import { Badge } from "@/components/ui/badge";
import { formatPct } from "./plan-card";
import { planTheme } from "./plan-theme";

function attendeesText(limit: number | null | undefined) {
  return limit == null ? "Bez limitu" : `Do ${limit}`;
}
function eventsText(limit: number | null | undefined) {
  return limit == null ? "Bez limitu" : `Do ${limit}`;
}
function commissionText(value: number | null | undefined) {
  return value == null ? "Indywidualnie" : value === 0 ? "Bez prowizji" : formatPct(value);
}

/**
 * Pełne porównanie pakietów: limity, funkcje w każdym pakiecie i funkcje z katalogu z opisami.
 * Na wąskim ekranie tabela przewija się w poziomie (z klawiatury też — region z fokusem).
 */
export function PlanComparison({
  plans,
  headingId,
  commissionHint,
}: {
  plans: PublicPlan[];
  headingId: string;
  commissionHint?: string;
}) {
  const groups = PLAN_CATALOG.map((group) => ({
    ...group,
    // Bez wierszy, których nie ma w żadnym pakiecie (same kreski nic nie mówią).
    features: group.features.filter((f) => plans.some((p) => p.features?.[f.key])),
  })).filter((group) => group.features.length > 0);
  const span = plans.length + 1;

  return (
    <section aria-labelledby={headingId} className="flex min-w-0 flex-col gap-4">
      <div>
        <h2 id={headingId} className="text-lg font-semibold">
          Porównanie funkcji
        </h2>
        <p className="text-sm text-muted-foreground">Co dokładnie zawiera każdy pakiet.</p>
      </div>
      <div
        tabIndex={0}
        role="region"
        aria-label="Tabela porównania pakietów"
        // relative: ukryte etykiety „Tak/Nie” (sr-only, absolute) liczą się względem tabeli,
        // a nie strony — inaczej poszerzały stronę na telefonie.
        className="relative max-w-full overflow-x-auto rounded-2xl border bg-card shadow-sm outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50"
      >
        <table className="w-full min-w-[720px] border-collapse text-sm">
          <caption className="sr-only">Porównanie funkcji pakietów</caption>
          <thead>
            <tr className="border-b bg-muted/40">
              <th scope="col" className="sticky left-0 z-10 w-[40%] bg-muted/40 p-3 text-left font-medium text-muted-foreground backdrop-blur">
                Funkcja
              </th>
              {plans.map((plan) => (
                <th key={plan.key} scope="col" className="p-3 text-center font-semibold">
                  <span className="flex items-center justify-center gap-1.5">
                    <span className={`size-2 rounded-full ${planTheme(plan.key).dot}`} aria-hidden="true" />
                    {plan.name}
                  </span>
                  <span className="block text-xs font-normal text-muted-foreground">{formatPlanPrice(plan).amount}</span>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            <GroupRow title="Limity" span={span} />
            <ValueRow label="Uczestnicy na wydarzenie" plans={plans} value={(p) => attendeesText(p.limits?.max_attendees_per_event)} />
            <ValueRow label="Aktywne wydarzenia" plans={plans} value={(p) => eventsText(p.limits?.max_events)} />
            <ValueRow
              label="Prowizja od sprzedanych biletów"
              hint={commissionHint}
              plans={plans}
              value={(p) => commissionText(p.limits?.ticket_commission_pct)}
            />
            <GroupRow title="W każdym pakiecie" span={span} />
            {ALWAYS_INCLUDED.map((item) => (
              <tr key={item} className="border-b last:border-b-0">
                <th scope="row" className="sticky left-0 z-10 bg-card p-3 text-left font-normal">
                  {item}
                </th>
                {plans.map((plan) => (
                  <td key={plan.key} className="p-3 text-center">
                    <Yes />
                  </td>
                ))}
              </tr>
            ))}
            {groups.map((group) => (
              <GroupFeatures key={group.title} group={group} plans={plans} />
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

function GroupRow({ title, span }: { title: string; span: number }) {
  return (
    <tr className="border-b bg-muted/20">
      <th scope="colgroup" colSpan={span} className="px-3 pt-5 pb-2 text-left text-xs font-semibold tracking-wide text-muted-foreground uppercase">
        {title}
      </th>
    </tr>
  );
}

function ValueRow({
  label,
  hint,
  plans,
  value,
}: {
  label: string;
  hint?: string;
  plans: PublicPlan[];
  value: (p: PublicPlan) => string;
}) {
  return (
    <tr className="border-b">
      <th scope="row" className="sticky left-0 z-10 bg-card p-3 text-left font-normal">
        {label}
        {hint && <span className="block text-xs text-muted-foreground">{hint}</span>}
      </th>
      {plans.map((plan) => (
        <td key={plan.key} className="p-3 text-center font-medium tabular-nums">
          {value(plan)}
        </td>
      ))}
    </tr>
  );
}

function GroupFeatures({ group, plans }: { group: CatalogGroup; plans: PublicPlan[] }) {
  return (
    <>
      <GroupRow title={group.title} span={plans.length + 1} />
      {group.features.map((f) => (
        <tr key={f.key} className="border-b last:border-b-0">
          <th scope="row" className="sticky left-0 z-10 bg-card p-3 text-left font-normal">
            <span className="flex flex-wrap items-center gap-1.5 font-medium">
              {f.title}
              {!f.ready && (
                <Badge variant="outline" className="text-[11px]">
                  Wkrótce
                </Badge>
              )}
            </span>
            <span className="block text-xs text-muted-foreground">{f.description}</span>
          </th>
          {plans.map((plan) => (
            <td key={plan.key} className="p-3 text-center">
              {plan.features?.[f.key] ? <Yes /> : <No />}
            </td>
          ))}
        </tr>
      ))}
    </>
  );
}

function Yes() {
  return (
    <>
      <Check className="mx-auto size-5 text-primary" aria-hidden="true" />
      <span className="sr-only">Tak</span>
    </>
  );
}

function No() {
  return (
    <>
      <Minus className="mx-auto size-4 text-muted-foreground/60" aria-hidden="true" />
      <span className="sr-only">Nie</span>
    </>
  );
}
