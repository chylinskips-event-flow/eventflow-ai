import Link from "next/link";
import { Building2 } from "lucide-react";
import type { Partner } from "@/lib/partners";
import { partnerTierLabel } from "@/lib/partner-options";
import { groupByTier } from "@/lib/moderator-core";
import { cn } from "@/lib/utils";

/** Logotypy partnerów pogrupowane wg poziomu; kafel prowadzi do profilu partnera. */
export function PartnerGrid({
  partners,
  hrefFor,
  headingLevel = 3,
}: {
  partners: Partner[];
  hrefFor: (id: string) => string;
  /** Poziom nagłówków grup: 3 pod sekcją z h2 (strona wydarzenia), 2 bezpośrednio pod h1. */
  headingLevel?: 2 | 3;
}) {
  const groups = groupByTier(partners);
  const Heading = headingLevel === 2 ? "h2" : "h3";
  return (
    <div className="flex flex-col gap-6">
      {groups.map((g) => {
        const big = g.tier === "gold";
        return (
          <div key={g.tier ?? "none"} className="flex flex-col gap-3">
            {groups.length > 1 && (
              <Heading className="text-xs font-semibold uppercase tracking-widest text-muted-foreground">
                {partnerTierLabel(g.tier) ?? "Partnerzy"}
              </Heading>
            )}
            <ul className={cn("grid gap-3 sm:gap-4", big ? "grid-cols-2 lg:grid-cols-3" : "grid-cols-2 sm:grid-cols-3 lg:grid-cols-4")}>
              {g.items.map((p) => (
                <li key={p.id}>
                  <Link
                    href={hrefFor(p.id)}
                    data-ev-card="" className="flex h-full flex-col items-center justify-center gap-3 rounded-2xl border bg-card p-4 text-center shadow-sm transition-[box-shadow,transform] hover:-translate-y-0.5 hover:shadow-md sm:p-5"
                  >
                    <span className={cn("flex w-full items-center justify-center", big ? "h-16 sm:h-20" : "h-12 sm:h-14")}>
                      {p.logo_url ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img src={p.logo_url} alt={p.name} className="max-h-full max-w-full object-contain" />
                      ) : (
                        <span className="flex size-12 items-center justify-center rounded-xl bg-primary/10 text-primary">
                          <Building2 className="size-6" aria-hidden="true" />
                        </span>
                      )}
                    </span>
                    <span className="text-sm font-medium">{p.name}</span>
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        );
      })}
    </div>
  );
}
