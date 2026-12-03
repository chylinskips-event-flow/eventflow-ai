import { Badge } from "@/components/ui/badge";
import { planTheme } from "@/components/pricing/plan-theme";
import type { EffectivePlan } from "@/lib/platform-data";
import type { PlatformSelection } from "@/lib/platform-selection";
import { cn } from "@/lib/utils";

const SOURCE_LABEL: Record<EffectivePlan["source"], string> = {
  override: "override",
  subscription: "Stripe",
  default: "domyślny",
  billing_disabled: "brak konfiguracji",
  selection: "wybór testowy",
};

/** Efektywny plan organizacji + skąd wynika (override / Stripe / domyślny Free). */
export function PlanBadge({ plan }: { plan: EffectivePlan }) {
  return (
    <span className="inline-flex flex-wrap items-center gap-1">
      <Badge variant="indigo">{plan.planName ?? "—"}</Badge>
      <Badge variant={plan.source === "override" ? "warning" : "outline"}>
        {SOURCE_LABEL[plan.source]}
      </Badge>
      {plan.overrideExpired && <Badge variant="secondary">override wygasł</Badge>}
    </span>
  );
}

/** Pakiet wybrany przez organizatora na czas testów: kropka w kolorze pakietu + nazwa (+ data). */
export function SelectionBadge({
  selection,
  showDate = false,
}: {
  selection: PlatformSelection | null;
  showDate?: boolean;
}) {
  if (!selection) return <span className="text-sm text-muted-foreground">nie wybrano</span>;
  const theme = planTheme(selection.plan_key);
  return (
    <span className="inline-flex flex-col gap-0.5">
      <span className="inline-flex items-center gap-1.5 text-sm font-medium">
        <span className={cn("size-2.5 shrink-0 rounded-full", theme.dot)} aria-hidden="true" />
        {selection.plan_name ?? selection.plan_key}
        {!selection.plan_active && <Badge variant="secondary">nieaktywny</Badge>}
      </span>
      {showDate && (
        <span className="text-xs text-muted-foreground">{formatDate(selection.updated_at)}</span>
      )}
    </span>
  );
}

export function formatDate(iso: string | null | undefined) {
  return iso
    ? new Intl.DateTimeFormat("pl-PL", { dateStyle: "medium" }).format(new Date(iso))
    : "—";
}

export function formatDateTime(iso: string) {
  return new Intl.DateTimeFormat("pl-PL", {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: "Europe/Warsaw",
  }).format(new Date(iso));
}
