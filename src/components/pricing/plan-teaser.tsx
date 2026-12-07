import Link from "next/link";
import { ArrowRight, Check } from "lucide-react";
import { Button } from "@/components/ui/button";
import { PLAN_CATALOG, formatPlanPrice } from "@/lib/plan-catalog";
import type { PublicPlan } from "@/lib/plans-public";
import { cn } from "@/lib/utils";
import { planLimits } from "./plan-card";
import { planTheme } from "./plan-theme";

/** Ile funkcji pokazujemy na karcie skrótu (pełna lista na /cennik). */
const FEATURES_ON_CARD = 4;

/**
 * Karta pakietu w skrócie cennika na stronie głównej: dla kogo, cena, limity, najważniejsze
 * funkcje (to, czego nie ma w tańszym pakiecie) i przycisk wyboru. `featured` — karta wyróżniona
 * kolorem marki (pakiet dla konferencji).
 */
export function PlanTeaserCard({
  plan,
  previous,
  featured = false,
}: {
  plan: PublicPlan;
  previous: PublicPlan | null;
  featured?: boolean;
}) {
  const theme = planTheme(plan.key);
  const price = formatPlanPrice(plan);
  const all = PLAN_CATALOG.flatMap((g) => g.features).filter((f) => f.ready);
  const added = all.filter((f) => plan.features?.[f.key] && !(previous?.features?.[f.key] ?? false));
  const shown = added.slice(0, FEATURES_ON_CARD);
  const more = added.length - shown.length;
  const enterprise = plan.key === "enterprise";

  return (
    <li
      className={cn(
        "relative flex flex-col rounded-3xl border p-6 transition-shadow",
        featured
          ? "border-primary bg-primary text-primary-foreground shadow-xl shadow-primary/25 lg:-my-3 lg:py-9"
          : "bg-card shadow-sm hover:shadow-md",
      )}
    >
      <div className="flex items-center gap-3">
        <span
          className={cn(
            "flex size-11 shrink-0 items-center justify-center rounded-2xl",
            featured ? "bg-white/15 text-primary-foreground" : theme.tile,
          )}
        >
          <theme.icon className="size-5" aria-hidden="true" />
        </span>
        <h3 className="text-xl font-semibold">{plan.name}</h3>
      </div>
      <p className={cn("mt-3 min-h-10 text-sm leading-5", featured ? "text-primary-foreground/80" : "text-muted-foreground")}>
        {theme.tagline}
      </p>

      <div className="mt-5 flex min-h-16 flex-col justify-end">
        <p className={cn("leading-none font-bold tracking-tight", price.amount.length > 10 ? "text-3xl" : "text-4xl")}>
          {price.amount}
        </p>
        <p className={cn("mt-2 text-xs", featured ? "text-primary-foreground/75" : "text-muted-foreground")}>
          {price.unit ?? " "}
        </p>
      </div>

      <ul className={cn("mt-6 flex flex-col gap-2 border-t pt-5 text-sm", featured ? "border-white/20" : "")}>
        {planLimits(plan).map(({ icon: Icon, text }) => (
          <li key={text} className="flex items-start gap-2.5">
            <Icon className={cn("mt-0.5 size-4 shrink-0", featured ? "text-primary-foreground/80" : "text-muted-foreground")} aria-hidden="true" />
            <span>{text}</span>
          </li>
        ))}
      </ul>

      {shown.length > 0 && (
        <div className="mt-5 flex flex-1 flex-col gap-2.5">
          <p className={cn("text-xs font-semibold uppercase tracking-wide", featured ? "text-primary-foreground/75" : "text-muted-foreground")}>
            {previous ? `Wszystko z ${previous.name}, a także` : "W pakiecie"}
          </p>
          <ul className="flex flex-col gap-2 text-sm">
            {shown.map((f) => (
              <li key={f.key} className="flex items-start gap-2.5">
                <Check className={cn("mt-0.5 size-4 shrink-0", featured ? "text-primary-foreground" : theme.check)} aria-hidden="true" />
                <span>{f.short}</span>
              </li>
            ))}
            {more > 0 && (
              <li className={cn("pl-6.5 text-xs", featured ? "text-primary-foreground/75" : "text-muted-foreground")}>
                i {more} więcej — w porównaniu pakietów
              </li>
            )}
          </ul>
        </div>
      )}

      <Button
        asChild
        size="lg"
        className={cn(
          "mt-7 w-full",
          featured ? "bg-white text-primary shadow-sm hover:bg-white/90" : theme.button,
        )}
      >
        <Link href={enterprise ? "/kontakt?pakiet=enterprise" : `/start?plan=${encodeURIComponent(plan.key)}`}>
          {enterprise ? "Porozmawiajmy" : `Wybierz ${plan.name}`}
          <ArrowRight className="size-4" aria-hidden="true" />
        </Link>
      </Button>
    </li>
  );
}
