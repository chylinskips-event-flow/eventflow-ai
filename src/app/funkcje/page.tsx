import type { Metadata } from "next";
import Link from "next/link";
import { ArrowRight, Check } from "lucide-react";
import { MarketingHeader } from "@/components/marketing-header";
import { SiteFooter } from "@/components/site-footer";
import { AudienceBenefits, benefitLabel } from "@/components/marketing/audience-benefits";
import { FeatureShot } from "@/components/marketing/feature-shot";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { isBillingEnabled } from "@/lib/entitlements";
import { AUDIENCES, DIFFERENTIATORS, MODULES } from "@/lib/marketing-features";
import { isPartnerLeadsEnabled } from "@/lib/partner-leads";
import { planAvailabilityLabel } from "@/lib/plan-catalog";
import { getPublicPlans } from "@/lib/plans-public";
import { cn } from "@/lib/utils";

export const metadata: Metadata = {
  title: "Funkcje",
  description:
    "Funkcje Eventro dla organizatora, uczestnika i partnera przed wydarzeniem, w trakcie i po nim: strona i bilety, recepcja z QR, Q&A, networking z dopasowaniem AI, panel partnera i raport.",
  alternates: { canonical: "/funkcje" },
};

export default async function FeaturesPage() {
  const plans = await getPublicPlans();
  const leadsEnabled = isPartnerLeadsEnabled();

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
              Funkcje dla organizatora, uczestnika i partnera
            </h1>
            <p className="max-w-2xl text-lg text-muted-foreground text-balance">
              Organizator prowadzi wydarzenie, uczestnik poznaje nowe osoby, a partner zbiera kontakty. Każdy
              korzysta z przeglądarki, przed wydarzeniem, w trakcie i po nim, bez instalowania aplikacji.
            </p>
            <nav aria-label="Dla kogo" className="flex flex-wrap justify-center gap-2">
              {AUDIENCES.map((a) => (
                <a
                  key={a.key}
                  href={`#${a.key}`}
                  className="inline-flex items-center gap-2 rounded-full border bg-background px-4 py-1.5 text-sm font-medium transition-colors hover:border-primary/50 hover:text-primary"
                >
                  <a.icon className="size-4" aria-hidden="true" />
                  {a.title}
                </a>
              ))}
            </nav>
          </div>
        </section>

        {AUDIENCES.map((audience, ai) => {
          const modules = MODULES.filter((m) => m.audience === audience.key);
          return (
            <section
              key={audience.key}
              id={audience.key}
              aria-labelledby={`${audience.key}-heading`}
              className={cn("scroll-mt-16 border-b", ai % 2 === 1 && "bg-muted/40")}
            >
              <div className="mx-auto flex max-w-6xl flex-col gap-12 px-4 py-16 sm:px-6 sm:py-20">
                <div className="flex flex-col gap-6">
                  <div className="flex items-start gap-4">
                    <span className="flex size-12 shrink-0 items-center justify-center rounded-2xl bg-primary text-primary-foreground">
                      <audience.icon className="size-6" aria-hidden="true" />
                    </span>
                    <div>
                      <h2 id={`${audience.key}-heading`} className="text-3xl font-semibold tracking-tight">
                        {audience.title}
                      </h2>
                      <p className="mt-1 max-w-2xl text-muted-foreground">{audience.lead}</p>
                    </div>
                  </div>
                  <AudienceBenefits audience={audience.key} plans={plans} leadsEnabled={leadsEnabled} linkBase="#" />
                </div>

                {modules.map((m, i) => {
                  const soon = m.needsPartnerLeads && !leadsEnabled;
                  const availability = soon ? { label: "Wkrótce", everyPlan: false } : planAvailabilityLabel(plans, m.feature);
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
                          <Badge variant={soon ? "outline" : availability.everyPlan ? "success" : "indigo"}>
                            {availability.label}
                          </Badge>
                        </div>
                        <h3 id={`${m.id}-title`} className="text-2xl font-semibold tracking-tight">
                          {m.title}
                        </h3>
                        <p className="text-muted-foreground">{m.lead}</p>
                        <ul className="flex flex-col gap-2.5">
                          {m.points.map((point) => {
                            const label = soon ? null : benefitLabel(point, plans, leadsEnabled);
                            const showLabel = label && label.toLowerCase() !== availability.label.toLowerCase();
                            return (
                              <li key={point.text} className="flex gap-2.5 text-sm">
                                <Check className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden="true" />
                                <span>
                                  {point.text}
                                  {showLabel && (
                                    <span className="ml-1.5 text-xs font-medium whitespace-nowrap text-muted-foreground">
                                      ({label})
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
                        priority={ai === 0 && i === 0}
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
            Porównaj pakiety i limity{!isBillingEnabled() && ". W okresie testów wybór pakietu jest bezpłatny"}.
          </p>
          <Button asChild size="lg">
            <Link href="/cennik">
              Zobacz cennik
              <ArrowRight className="size-4" aria-hidden="true" />
            </Link>
          </Button>
        </section>
      </main>

      <SiteFooter />
    </div>
  );
}
