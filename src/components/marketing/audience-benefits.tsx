import Link from "next/link";
import { Check } from "lucide-react";
import { BENEFITS, PHASES, type Audience, type Benefit } from "@/lib/marketing-features";
import { planAvailabilityLabel } from "@/lib/plan-catalog";
import type { PublicPlan } from "@/lib/plans-public";
import { cn } from "@/lib/utils";

/** Etykieta przy korzyści: „Wkrótce” albo „od pakietu X” (nic, gdy w każdym pakiecie). */
export function benefitLabel(benefit: { feature?: string | null; needsPartnerLeads?: boolean }, plans: PublicPlan[], leadsEnabled: boolean): string | null {
  if (benefit.needsPartnerLeads && !leadsEnabled) return "Wkrótce";
  if (!benefit.feature) return null;
  const availability = planAvailabilityLabel(plans, benefit.feature);
  if (availability.everyPlan) return null;
  return availability.label === "Wkrótce" ? "Wkrótce" : availability.label.replace(/^Od /, "od ");
}

/**
 * Korzyści jednej grupy w trzech kolumnach etapów (przed / w trakcie / po).
 * `linkBase` — prefiks kotwic modułów: "#" na /funkcje, "/funkcje#" na innych stronach.
 */
export function AudienceBenefits({
  audience,
  plans,
  leadsEnabled,
  linkBase,
  className,
}: {
  audience: Audience;
  plans: PublicPlan[];
  leadsEnabled: boolean;
  linkBase: string;
  className?: string;
}) {
  const benefits = BENEFITS[audience];
  return (
    <div className={cn("grid gap-4 md:grid-cols-3", className)}>
      {PHASES.map((phase) => (
        <div key={phase.key} className="flex flex-col gap-3 rounded-2xl border bg-card p-5">
          <h3 className="text-xs font-semibold tracking-wide text-primary uppercase">{phase.title}</h3>
          <ul className="flex flex-col gap-2.5">
            {benefits
              .filter((b) => b.phase === phase.key)
              .map((b) => (
                <BenefitItem key={b.text} benefit={b} label={benefitLabel(b, plans, leadsEnabled)} linkBase={linkBase} />
              ))}
          </ul>
        </div>
      ))}
    </div>
  );
}

function BenefitItem({ benefit, label, linkBase }: { benefit: Benefit; label: string | null; linkBase: string }) {
  const content = (
    <>
      <Check className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden="true" />
      <span>
        {benefit.text}
        {label && <span className="ml-1.5 text-xs font-medium whitespace-nowrap text-muted-foreground">({label})</span>}
      </span>
    </>
  );
  return (
    <li className="text-sm">
      {benefit.module ? (
        <Link href={`${linkBase}${benefit.module}`} className="flex gap-2 rounded-md transition-colors hover:text-primary">
          {content}
        </Link>
      ) : (
        <span className="flex gap-2">{content}</span>
      )}
    </li>
  );
}
