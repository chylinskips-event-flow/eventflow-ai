import type { Metadata } from "next";
import Link from "next/link";
import Image from "next/image";
import {
  ArrowRight,
  CalendarClock,
  Check,
  ChevronDown,
  Sparkles,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { FeatureShot } from "@/components/marketing/feature-shot";
import { PlanTeaserCard } from "@/components/pricing/plan-teaser";
import { AUDIENCES, BENEFITS, DIFFERENTIATORS, PHASES } from "@/lib/marketing-features";
import { benefitLabel } from "@/components/marketing/audience-benefits";
import { isPartnerLeadsEnabled } from "@/lib/partner-leads";
import { getPublicPlans } from "@/lib/plans-public";
import { isBillingEnabled } from "@/lib/entitlements";
import { SiteFooter } from "@/components/site-footer";
import { MarketingHeader } from "@/components/marketing-header";

// Wariant B jako meta description (SEO) — reszta metadanych (title template,
// tagline) dziedziczy z root layoutu.
export const metadata: Metadata = {
  description:
    "Platforma eventowa z networkingiem opartym na AI — rejestracja, agenda i inteligentne dopasowania kontaktów w jednym miejscu.",
};

// Jak to działa — trzy kroki od utworzenia wydarzenia do kontaktów po evencie.
const steps = [
  {
    title: "Utwórz wydarzenie",
    description:
      "Załóż wydarzenie, ustaw agendę i prelegentów, otwórz rejestrację. Stronę wydarzenia dostajesz od razu.",
  },
  {
    title: "Uczestnicy dołączają",
    description:
      "Rejestrują się przez link, uzupełniają profil networkingowy i przeglądają agendę na swoich telefonach.",
  },
  {
    title: "AI łączy właściwych ludzi",
    description:
      "W trakcie wydarzenia podpowiada kontakty i ułatwia wymianę, a po nim podsumowuje poznane osoby mailem.",
  },
];

// Pytania ogólne — odpowiedzi zgodne z tym, jak działa aplikacja (bez obietnic, których nie da się sprawdzić).
const FAQ = [
  {
    q: "Czy uczestnicy muszą instalować aplikację?",
    a: "Nie. Uczestnicy, obsługa recepcji i partnerzy korzystają z przeglądarki w telefonie lub komputerze — wystarczy link.",
  },
  {
    q: "Jak przyjmuję płatności za bilety?",
    a: "Przez Przelewy24 — pieniądze trafiają bezpośrednio na konto organizatora.",
  },
  {
    q: "Czy partnerzy dostają dane uczestników?",
    a: "Tylko za zgodą uczestnika: kontakt trafia do partnera, gdy uczestnik sam się na to zgodzi, np. przy stoisku.",
  },
  {
    q: "Ile to kosztuje?",
    a: "Zależy od pakietu — od Free bez opłat po Enterprise z wyceną indywidualną. Szczegóły i porównanie funkcji znajdziesz w cenniku.",
  },
];

export default async function Home() {
  const plans = await getPublicPlans();
  const testMode = !isBillingEnabled();
  const leadsEnabled = isPartnerLeadsEnabled();

  return (
    <div className="flex min-h-screen flex-col">
      <MarketingHeader />

      <main className="flex-1">
        {/* Hero */}
        <section className="relative isolate flex items-center overflow-hidden lg:min-h-[600px]">
          {/* Desktop: zdjęcie full-bleed po prawej (hidden na mobile) */}
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src="/hero/home-powitanie.webp"
            alt="Uczestnicy wydarzenia witają się — on pokazuje kod QR w telefonie"
            fetchPriority="high"
            className="pointer-events-none absolute right-0 top-0 -z-10 hidden h-full w-[58vw] object-cover object-[60%_center] lg:block [-webkit-mask-image:linear-gradient(to_right,transparent_0%,transparent_4%,#000_34%,#000_100%)] [mask-image:linear-gradient(to_right,transparent_0%,transparent_4%,#000_34%,#000_100%)]"
          />

          <div className="mx-auto w-full max-w-6xl px-4 py-20 lg:py-28">
            <div className="flex max-w-xl flex-col items-center gap-6 text-center lg:items-start lg:text-left">
              <span className="inline-flex items-center gap-2 rounded-full border bg-muted px-3 py-1 text-xs font-medium text-muted-foreground">
                <Sparkles className="size-3.5" />
                Networking napędzany AI
              </span>
              <h1 className="text-4xl font-semibold tracking-tight text-balance sm:text-5xl">
                Wydarzenia, które łączą właściwych ludzi
              </h1>
              <p className="text-lg text-muted-foreground text-balance">
                Rejestracja w 30 sekund bez aplikacji, agenda na żywo i networking
                z AI, który podpowiada uczestnikom, z kim naprawdę warto
                porozmawiać — i dlaczego.
              </p>
              <div className="flex flex-col gap-3 sm:flex-row">
                <Button asChild size="lg">
                  <Link href="/cennik">
                    Zacznij — wybierz pakiet <ArrowRight className="size-4" />
                  </Link>
                </Button>
                <Button asChild size="lg" variant="outline">
                  <a href="#jak-to-dziala">Zobacz, jak to działa</a>
                </Button>
              </div>

              {/* Mobile: zdjęcie baner pod CTA (hidden na desktop) */}
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src="/hero/home-powitanie.webp"
                alt="Uczestnicy wydarzenia witają się — on pokazuje kod QR w telefonie"
                className="mt-8 block h-[260px] w-full object-cover object-[60%_center] lg:hidden [-webkit-mask-image:linear-gradient(to_bottom,#000_34%,transparent_97%)] [mask-image:linear-gradient(to_bottom,#000_34%,transparent_97%)]"
              />
            </div>
          </div>
        </section>

        {/* Dla kogo — trzy grupy, w każdej korzyść przed, w trakcie i po wydarzeniu */}
        <section id="dla-kogo" aria-labelledby="audiences-heading" className="scroll-mt-16 border-t bg-muted/40">
          <div className="mx-auto max-w-6xl px-4 py-20">
            <div className="mx-auto mb-12 max-w-2xl text-center">
              <h2 id="audiences-heading" className="text-3xl font-semibold tracking-tight">
                Jedno wydarzenie, trzy perspektywy
              </h2>
              <p className="mt-3 text-muted-foreground">
                Organizator, uczestnik i partner — każdy ma w Eventro swoje miejsce przed wydarzeniem, w trakcie i po nim.
              </p>
            </div>
            <ul className="grid gap-4 lg:grid-cols-3">
              {AUDIENCES.map((audience) => (
                <li key={audience.key} className="flex flex-col gap-5 rounded-2xl border bg-card p-6 shadow-sm">
                  <div className="flex items-center gap-3">
                    <span className="flex size-11 shrink-0 items-center justify-center rounded-xl bg-primary text-primary-foreground">
                      <audience.icon className="size-5" aria-hidden="true" />
                    </span>
                    <h3 className="text-xl font-semibold">{audience.title}</h3>
                  </div>
                  <p className="text-sm text-muted-foreground">{audience.lead}</p>
                  <ol className="flex flex-col gap-3">
                    {PHASES.map((phase) => {
                      const benefit = BENEFITS[audience.key].find((b) => b.phase === phase.key && b.home);
                      if (!benefit) return null;
                      const label = benefitLabel(benefit, plans, leadsEnabled);
                      return (
                        <li key={phase.key} className="flex flex-col gap-0.5 rounded-xl bg-muted/50 px-3 py-2.5">
                          <span className="text-[11px] font-semibold tracking-wide text-primary uppercase">{phase.title}</span>
                          <span className="text-sm">
                            {benefit.text}
                            {label && <span className="ml-1.5 text-xs whitespace-nowrap text-muted-foreground">({label})</span>}
                          </span>
                        </li>
                      );
                    })}
                  </ol>
                  <Link
                    href={`/funkcje#${audience.key}`}
                    className="mt-auto inline-flex items-center gap-1.5 text-sm font-semibold text-primary underline-offset-4 hover:underline"
                  >
                    Wszystkie funkcje {audience.title.replace(/^Dla /, "dla ")}
                    <ArrowRight className="size-4" aria-hidden="true" />
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        </section>

        {/* Wyróżniki ze zrzutami aplikacji */}
        <section aria-labelledby="why-heading" className="border-t bg-muted/40">
          <div className="mx-auto grid max-w-6xl items-center gap-12 px-4 py-20 lg:grid-cols-2">
            <div className="flex flex-col gap-6">
              <h2 id="why-heading" className="text-3xl font-semibold tracking-tight">
                Dlaczego Eventro
              </h2>
              <ul className="flex flex-col gap-5">
                {DIFFERENTIATORS.map((d) => (
                  <li key={d.title} className="flex gap-3">
                    <span className="mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-full bg-primary text-primary-foreground">
                      <Check className="size-4" aria-hidden="true" />
                    </span>
                    <div>
                      <h3 className="font-semibold">{d.title}</h3>
                      <p className="text-sm text-muted-foreground">{d.text}</p>
                    </div>
                  </li>
                ))}
              </ul>
            </div>
            <div className="relative pb-10 sm:pb-16">
              <FeatureShot src="/funkcje/qa.webp" alt="Ekran rzutnika z pytaniami z sali" kind="desktop" />
              <FeatureShot
                src="/funkcje/panel-uczestnika.webp"
                alt="Panel uczestnika na telefonie z kodem QR"
                kind="phone"
                className="absolute right-2 -bottom-2 !w-[38%] !max-w-[200px] sm:right-6"
              />
            </div>
          </div>
        </section>

        {/* Jak to działa — 3 kroki */}
        <section id="jak-to-dziala" className="border-t bg-muted/40">
          <div className="mx-auto max-w-5xl px-4 py-20">
            <div className="mx-auto mb-12 max-w-2xl text-center">
              <h2 className="text-3xl font-semibold tracking-tight">
                Jak to działa
              </h2>
              <p className="mt-3 text-muted-foreground">
                Trzy kroki od pomysłu na wydarzenie do wartościowych kontaktów.
              </p>
            </div>
            <div className="grid gap-8 sm:grid-cols-3">
              {steps.map((step, index) => (
                <div key={step.title} className="flex flex-col gap-3">
                  <div className="flex size-10 items-center justify-center rounded-full bg-primary text-lg font-semibold text-primary-foreground">
                    {index + 1}
                  </div>
                  <h3 className="text-lg font-semibold">{step.title}</h3>
                  <p className="text-sm text-muted-foreground">
                    {step.description}
                  </p>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* Pakiety — skrót, szczegóły na /cennik */}
        {plans.length > 0 && (
          <section aria-labelledby="pricing-heading" className="mx-auto max-w-6xl px-4 py-20 md:py-24">
            <div className="mx-auto mb-10 max-w-2xl text-center">
              <p className="text-xs font-semibold uppercase tracking-[0.18em] text-primary">Cennik</p>
              <h2 id="pricing-heading" className="mt-2 text-3xl font-semibold tracking-tight md:text-4xl">
                Wybierz pakiet dla swojego wydarzenia
              </h2>
              <p className="mt-3 text-muted-foreground">
                Każdy kolejny pakiet zawiera wszystko z poprzedniego.
                {testMode && " W okresie testów wybór pakietu jest bezpłatny."}
              </p>
            </div>
            <ul className="grid items-stretch gap-5 sm:grid-cols-2 lg:grid-cols-4 lg:gap-4">
              {plans.map((plan, index) => (
                <PlanTeaserCard
                  key={plan.key}
                  plan={plan}
                  previous={index > 0 ? plans[index - 1] : null}
                  featured={plan.key === "business"}
                />
              ))}
            </ul>
            <p className="mt-10 text-center text-sm text-muted-foreground">
              Ceny netto za jedno wydarzenie.{" "}
              <Link href="/cennik" className="inline-flex items-center gap-1 font-medium text-primary underline-offset-4 hover:underline">
                Porównaj wszystkie funkcje pakietów <ArrowRight className="size-3.5" aria-hidden="true" />
              </Link>
            </p>
          </section>
        )}

        {/* FAQ */}
        <section aria-labelledby="faq-heading" className="border-t bg-muted/40">
          <div className="mx-auto flex max-w-3xl flex-col gap-6 px-4 py-20">
            <h2 id="faq-heading" className="text-center text-3xl font-semibold tracking-tight">
              Najczęstsze pytania
            </h2>
            <div className="flex flex-col divide-y rounded-2xl border bg-card">
              {FAQ.map((item) => (
                <details key={item.q} className="group px-5 py-4">
                  <summary className="flex cursor-pointer list-none items-center justify-between gap-3 font-medium [&::-webkit-details-marker]:hidden">
                    {item.q}
                    <ChevronDown
                      className="size-4 shrink-0 text-muted-foreground transition-transform group-open:rotate-180"
                      aria-hidden="true"
                    />
                  </summary>
                  <p className="mt-2 text-sm text-muted-foreground">{item.a}</p>
                </details>
              ))}
            </div>
          </div>
        </section>

        {/* CTA końcowe — baner na kolorze marki, zdjęcie wtopione w tło od strony tekstu */}
        <section aria-labelledby="cta-heading" className="mx-auto max-w-6xl px-4 py-20 md:py-24">
          <div className="relative isolate overflow-hidden rounded-3xl bg-primary text-primary-foreground shadow-xl shadow-primary/20 lg:grid lg:min-h-[440px] lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
            {/* Zdjęcie: na telefonie nad tekstem, na komputerze po prawej na pełną wysokość */}
            <div className="relative h-60 sm:h-72 lg:order-2 lg:h-auto">
              <Image
                src="/hero/cta-networking.webp"
                alt="Uczestnicy wydarzenia rozmawiają przy kawie w przerwie"
                fill
                sizes="(min-width:1024px) 560px, 100vw"
                className="object-cover object-[50%_30%]"
              />
              {/* Przejście w kolor marki: w dół na telefonie, w lewo na komputerze */}
              <div
                aria-hidden="true"
                className="absolute inset-0 bg-gradient-to-t from-primary via-primary/10 to-transparent lg:bg-gradient-to-r lg:from-primary lg:via-primary/20 lg:to-transparent"
              />
            </div>

            <div className="relative flex flex-col items-center gap-6 px-6 pt-2 pb-10 text-center sm:px-10 lg:items-start lg:justify-center lg:py-14 lg:pr-4 lg:pl-14 lg:text-left">
              <span className="flex size-12 items-center justify-center rounded-2xl bg-white/15">
                <CalendarClock className="size-6" aria-hidden="true" />
              </span>
              <h2 id="cta-heading" className="text-3xl font-semibold tracking-tight text-balance sm:text-4xl">
                Gotowy na wydarzenie, które łączy ludzi?
              </h2>
              <p className="max-w-md text-primary-foreground/85">
                Uruchom rejestrację i networking z AI już dziś — bez wdrożeń, bez
                aplikacji dla uczestników.
              </p>
              <div className="flex w-full flex-col gap-3 sm:w-auto sm:flex-row">
                <Button asChild size="lg" className="bg-white text-primary shadow-sm hover:bg-white/90">
                  <Link href="/cennik">
                    Zacznij — wybierz pakiet <ArrowRight className="size-4" />
                  </Link>
                </Button>
                <Button
                  asChild
                  size="lg"
                  variant="outline"
                  className="border-white/40 bg-transparent text-primary-foreground hover:bg-white/10 hover:text-primary-foreground"
                >
                  <Link href="/kontakt">Porozmawiajmy</Link>
                </Button>
              </div>
            </div>
          </div>
        </section>
      </main>

      <SiteFooter />
    </div>
  );
}
