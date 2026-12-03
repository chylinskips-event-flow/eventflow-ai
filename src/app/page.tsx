import type { Metadata } from "next";
import Link from "next/link";
import Image from "next/image";
import {
  ArrowRight,
  CalendarClock,
  Check,
  ChevronDown,
  Handshake,
  LayoutDashboard,
  Sparkles,
  UserRound,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { FeatureShot } from "@/components/marketing/feature-shot";
import { planTheme } from "@/components/pricing/plan-theme";
import { DIFFERENTIATORS, MODULES, PHASES } from "@/lib/marketing-features";
import { formatPlanPrice } from "@/lib/plan-catalog";
import { getPublicPlans } from "@/lib/plans-public";
import { isBillingEnabled } from "@/lib/entitlements";
import { LegalFooter } from "@/components/legal-footer";
import { MarketingHeader } from "@/components/marketing-header";

// Feather dla sekcji CTA (hero-nagrody) — radial, wtapia krawędzie w tło.
const ctaFeatherStyle = {
  maskImage:
    "radial-gradient(78% 82% at 54% 44%, #000 38%, rgba(0,0,0,0.55) 60%, rgba(0,0,0,0) 82%)",
  WebkitMaskImage:
    "radial-gradient(78% 82% at 54% 44%, #000 38%, rgba(0,0,0,0.55) 60%, rgba(0,0,0,0) 82%)",
};

// Wariant B jako meta description (SEO) — reszta metadanych (title template,
// tagline) dziedziczy z root layoutu.
export const metadata: Metadata = {
  description:
    "Platforma eventowa z networkingiem opartym na AI — rejestracja, agenda i inteligentne dopasowania kontaktów w jednym miejscu.",
};

// Trzy grupy odbiorców — do kogo mówi produkt i co z tego mają.
const groups = [
  {
    icon: LayoutDashboard,
    title: "Dla organizatorów",
    description:
      "Uruchom rejestrację, ułóż agendę i moderuj uczestników z jednego panelu. Bez wdrożeń i bez kodu.",
  },
  {
    icon: UserRound,
    title: "Dla uczestników",
    description:
      "Wejście przez link, agenda w telefonie i podpowiedzi, z kim warto się poznać. Wszystko bez instalowania aplikacji.",
  },
  {
    icon: Handshake,
    title: "Dla partnerów",
    description:
      "Docieraj do właściwych uczestników i zbieraj kontakty w zgodzie z RODO, dzięki wymianie za zgodą obu stron.",
  },
];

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

  return (
    <div className="flex min-h-screen flex-col">
      <MarketingHeader />

      <main className="flex-1">
        {/* Hero */}
        <section className="relative isolate flex items-center overflow-hidden lg:min-h-[600px]">
          {/* Desktop: zdjęcie full-bleed po prawej (hidden na mobile) */}
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src="/hero/hero-home.webp"
            alt="Uczestnik wydarzenia z telefonem podczas networkingu"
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
                src="/hero/hero-home.webp"
                alt="Uczestnik wydarzenia z telefonem podczas networkingu"
                className="mt-8 block h-[260px] w-full object-cover object-[60%_center] lg:hidden [-webkit-mask-image:linear-gradient(to_bottom,#000_34%,transparent_97%)] [mask-image:linear-gradient(to_bottom,#000_34%,transparent_97%)]"
              />
            </div>
          </div>
        </section>

        {/* Trzy grupy odbiorców */}
        <section id="dla-kogo" className="border-t bg-muted/40">
          <div className="mx-auto grid max-w-5xl gap-6 px-4 py-16 sm:grid-cols-3">
            {groups.map((group) => (
              <div
                key={group.title}
                className="flex flex-col gap-3 rounded-xl border bg-background p-6"
              >
                <group.icon className="size-8 text-primary" />
                <h2 className="text-lg font-semibold">{group.title}</h2>
                <p className="text-sm text-muted-foreground">
                  {group.description}
                </p>
              </div>
            ))}
          </div>
        </section>

        {/* Cały event — cztery etapy z modułami (szczegóły na /funkcje) */}
        <section id="funkcje" aria-labelledby="phases-heading" className="mx-auto max-w-6xl scroll-mt-16 px-4 py-20">
          <div className="mx-auto mb-12 max-w-2xl text-center">
            <h2 id="phases-heading" className="text-3xl font-semibold tracking-tight">
              Cały event w jednym miejscu
            </h2>
            <p className="mt-3 text-muted-foreground">
              Od strony i biletów po kontakty i zdjęcia po wydarzeniu — bez łączenia kilku narzędzi.
            </p>
          </div>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {PHASES.map((phase, i) => (
              <div key={phase.key} className="flex flex-col gap-4 rounded-2xl border bg-card p-5">
                <div>
                  <p className="text-xs font-semibold text-primary">{i + 1} / {PHASES.length}</p>
                  <h3 className="mt-1 text-lg font-semibold">{phase.title}</h3>
                  <p className="mt-1 text-sm text-muted-foreground">{phase.lead}</p>
                </div>
                <ul className="flex flex-col gap-1">
                  {MODULES.filter((m) => m.phase === phase.key).map((m) => (
                    <li key={m.id}>
                      <Link
                        href={`/funkcje#${m.id}`}
                        className="group flex items-center gap-2.5 rounded-lg px-2 py-1.5 text-sm transition-colors hover:bg-muted"
                      >
                        <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
                          <m.icon className="size-4" aria-hidden="true" />
                        </span>
                        <span className="flex-1 font-medium">{m.title}</span>
                        <ArrowRight
                          className="size-3.5 text-muted-foreground opacity-0 transition-opacity group-hover:opacity-100"
                          aria-hidden="true"
                        />
                      </Link>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
          <div className="mt-10 flex justify-center">
            <Button asChild variant="outline" size="lg">
              <Link href="/funkcje">
                Zobacz wszystkie funkcje <ArrowRight className="size-4" />
              </Link>
            </Button>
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
          <section aria-labelledby="pricing-heading" className="mx-auto max-w-6xl px-4 py-20">
            <div className="mx-auto mb-10 max-w-2xl text-center">
              <h2 id="pricing-heading" className="text-3xl font-semibold tracking-tight">
                Pakiety
              </h2>
              <p className="mt-3 text-muted-foreground">
                Każdy kolejny pakiet zawiera wszystko z poprzedniego.
                {testMode && " W okresie testów wybór pakietu jest bezpłatny."}
              </p>
            </div>
            <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              {plans.map((plan) => {
                const price = formatPlanPrice(plan);
                const theme = planTheme(plan.key);
                return (
                  <li key={plan.key} className="flex flex-col overflow-hidden rounded-2xl border bg-card shadow-sm">
                    <div className={`h-1.5 ${theme.bar}`} aria-hidden="true" />
                    <div className="flex flex-1 flex-col gap-4 p-5">
                      <div className="flex items-center gap-3">
                        <span className={`flex size-9 shrink-0 items-center justify-center rounded-xl ${theme.tile}`}>
                          <theme.icon className="size-4" aria-hidden="true" />
                        </span>
                        <div className="min-w-0">
                          <h3 className="font-semibold">{plan.name}</h3>
                          <p className="truncate text-xs text-muted-foreground">{theme.tagline}</p>
                        </div>
                      </div>
                      <p>
                        <span className="text-2xl leading-none font-bold tracking-tight">{price.amount}</span>
                        <span className="mt-1 block text-xs text-muted-foreground">{price.unit ?? "\u00a0"}</span>
                      </p>
                    </div>
                  </li>
                );
              })}
            </ul>
            <div className="mt-8 flex justify-center">
              <Button asChild size="lg">
                <Link href="/cennik">
                  Porównaj pakiety i zacznij <ArrowRight className="size-4" />
                </Link>
              </Button>
            </div>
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

        {/* CTA końcowe */}
        <section className="mx-auto max-w-6xl px-4 py-24">
          <div className="flex flex-col items-center gap-10 text-center lg:grid lg:grid-cols-2 lg:items-center lg:gap-16 lg:text-left">
            {/* Tekst + przycisk */}
            <div className="flex flex-col items-center gap-6 lg:items-start">
              <CalendarClock className="size-10 text-primary" />
              <h2 className="text-3xl font-semibold tracking-tight text-balance sm:text-4xl">
                Gotowy na wydarzenie, które łączy ludzi?
              </h2>
              <p className="max-w-xl text-muted-foreground">
                Uruchom rejestrację i networking z AI już dziś — bez wdrożeń, bez
                aplikacji dla uczestników.
              </p>
              <Button asChild size="lg">
                <Link href="/cennik">
                  Zacznij — wybierz pakiet <ArrowRight className="size-4" />
                </Link>
              </Button>
            </div>

            {/* Zdjęcie */}
            <div className="w-full max-w-lg lg:max-w-none">
              <Image
                src="/hero/hero-nagrody.webp"
                alt="Uczestniczka wydarzenia świętująca z pucharem — owacje na sali"
                width={1000}
                height={1000}
                sizes="(min-width:1024px) 42vw, 90vw"
                className="w-full max-h-[280px] object-cover object-top lg:max-h-none lg:h-auto"
                style={ctaFeatherStyle}
              />
            </div>
          </div>
        </section>
      </main>

      <LegalFooter />
    </div>
  );
}
