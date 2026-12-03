import type { Metadata } from "next";
import Link from "next/link";
import { ArrowRight, Check } from "lucide-react";
import { MarketingHeader } from "@/components/marketing-header";
import { LegalFooter } from "@/components/legal-footer";
import { FeatureShot } from "@/components/marketing/feature-shot";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { DIFFERENTIATORS, MODULES, PHASES } from "@/lib/marketing-features";
import { planAvailabilityLabel } from "@/lib/plan-catalog";
import { getPublicPlans } from "@/lib/plans-public";
import { isBillingEnabled } from "@/lib/entitlements";
import { cn } from "@/lib/utils";

export const metadata: Metadata = {
  title: "Funkcje",
  description:
    "Strona wydarzenia, rejestracja i bilety, recepcja z kodem QR, identyfikatory, posiłki, Q&A, Business Mixer, grywalizacja, networking z AI i panel partnera — wszystkie funkcje Eventro.",
  alternates: { canonical: "/funkcje" },
};

export default async function FeaturesPage() {
  const plans = await getPublicPlans();

  return (
    <div className="flex min-h-screen flex-col">
      <MarketingHeader current="/funkcje" />

      <main className="flex-1">
        <section className="relative isolate overflow-hidden border-b">
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 -z-10"
            style={{
              background:
                "radial-gradient(60% 80% at 50% 0%, color-mix(in oklab, var(--primary) 12%, transparent), transparent 75%)",
            }}
          />
          <div className="mx-auto flex max-w-3xl flex-col items-center gap-5 px-4 py-14 text-center sm:py-20">
            <span className="rounded-full border bg-background/70 px-3 py-1 text-xs font-medium text-muted-foreground">
              Funkcje
            </span>
            <h1 className="text-4xl font-semibold tracking-tight text-balance sm:text-5xl">
              Cały event w jednym miejscu
            </h1>
            <p className="max-w-2xl text-lg text-muted-foreground text-balance">
              Od strony i biletów, przez recepcję i salę, po kontakty i zdjęcia po wydarzeniu. Uczestnicy, obsługa i
              partnerzy korzystają z przeglądarki — bez instalowania aplikacji.
            </p>
            <nav aria-label="Etapy wydarzenia" className="flex flex-wrap justify-center gap-2">
              {PHASES.map((phase) => (
                <a
                  key={phase.key}
                  href={`#${phase.key}`}
                  className="rounded-full border bg-background px-4 py-1.5 text-sm font-medium transition-colors hover:border-primary/50 hover:text-primary"
                >
                  {phase.title}
                </a>
              ))}
            </nav>
          </div>
        </section>

        {PHASES.map((phase, phaseIndex) => {
          const modules = MODULES.filter((m) => m.phase === phase.key);
          return (
            <section
              key={phase.key}
              id={phase.key}
              aria-labelledby={`${phase.key}-heading`}
              className={cn("scroll-mt-16 border-b", phaseIndex % 2 === 1 && "bg-muted/40")}
            >
              <div className="mx-auto flex max-w-6xl flex-col gap-14 px-4 py-16 sm:px-6 sm:py-20">
                <div className="flex flex-col gap-2">
                  <p className="text-sm font-semibold text-primary">
                    {phaseIndex + 1} / {PHASES.length}
                  </p>
                  <h2 id={`${phase.key}-heading`} className="text-3xl font-semibold tracking-tight">
                    {phase.title}
                  </h2>
                  <p className="text-muted-foreground">{phase.lead}</p>
                </div>

                {modules.map((m, i) => {
                  const availability = planAvailabilityLabel(plans, m.feature);
                  const reversed = i % 2 === 1;
                  return (
                    <article
                      key={m.id}
                      id={m.id}
                      aria-labelledby={`${m.id}-title`}
                      className="grid scroll-mt-20 items-center gap-8 lg:grid-cols-2 lg:gap-14"
                    >
                      <div className={cn("flex flex-col gap-4", reversed && "lg:order-2")}>
                        <div className="flex flex-wrap items-center gap-3">
                          <span className="flex size-11 items-center justify-center rounded-xl bg-primary/10 text-primary">
                            <m.icon className="size-5" aria-hidden="true" />
                          </span>
                          <Badge variant={availability.everyPlan ? "success" : "indigo"}>{availability.label}</Badge>
                        </div>
                        <h3 id={`${m.id}-title`} className="text-2xl font-semibold tracking-tight">
                          {m.title}
                        </h3>
                        <p className="text-muted-foreground">{m.lead}</p>
                        <ul className="flex flex-col gap-2.5">
                          {m.points.map((point) => {
                            const pointPlan = point.feature ? planAvailabilityLabel(plans, point.feature) : null;
                            const showPointPlan = pointPlan && pointPlan.label !== availability.label;
                            return (
                              <li key={point.text} className="flex gap-2.5 text-sm">
                                <Check className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden="true" />
                                <span>
                                  {point.text}
                                  {showPointPlan && (
                                    <span className="ml-1.5 whitespace-nowrap text-xs font-medium text-muted-foreground">
                                      ({pointPlan.label.charAt(0).toLowerCase() + pointPlan.label.slice(1)})
                                    </span>
                                  )}
                                </span>
                              </li>
                            );
                          })}
                        </ul>
                      </div>
                      <FeatureShot
                        src={m.image.src}
                        alt={m.image.alt}
                        kind={m.image.kind}
                        className={cn(reversed && "lg:order-1")}
                        priority={phaseIndex === 0 && i === 0}
                      />
                    </article>
                  );
                })}
              </div>
            </section>
          );
        })}

        <section aria-labelledby="why-heading" className="border-b">
          <div className="mx-auto flex max-w-6xl flex-col gap-8 px-4 py-16 sm:px-6 sm:py-20">
            <h2 id="why-heading" className="text-3xl font-semibold tracking-tight">
              Dlaczego Eventro
            </h2>
            <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              {DIFFERENTIATORS.map((d) => (
                <li key={d.title} className="flex flex-col gap-2 rounded-2xl border bg-card p-5">
                  <h3 className="font-semibold">{d.title}</h3>
                  <p className="text-sm text-muted-foreground">{d.text}</p>
                </li>
              ))}
            </ul>
          </div>
        </section>

        <section className="mx-auto flex max-w-3xl flex-col items-center gap-5 px-4 py-20 text-center">
          <h2 className="text-3xl font-semibold tracking-tight text-balance">Wybierz pakiet i zacznij</h2>
          <p className="text-muted-foreground">
            Porównaj pakiety i limity{!isBillingEnabled() && " — w okresie testów wybór pakietu jest bezpłatny"}.
          </p>
          <Button asChild size="lg">
            <Link href="/cennik">
              Zobacz cennik
              <ArrowRight className="size-4" aria-hidden="true" />
            </Link>
          </Button>
        </section>
      </main>

      <LegalFooter />
    </div>
  );
}
