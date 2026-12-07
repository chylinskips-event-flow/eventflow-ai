import type { Metadata } from "next";
import Link from "next/link";
import { ArrowRight, ChevronDown, FlaskConical, Mail, Building2, CalendarPlus, Package } from "lucide-react";
import { MarketingHeader } from "@/components/marketing-header";
import { SiteFooter } from "@/components/site-footer";
import { PlanCard, planButtonClass } from "@/components/pricing/plan-card";
import { PlanComparison } from "@/components/pricing/plan-comparison";
import { Button } from "@/components/ui/button";
import { isBillingEnabled } from "@/lib/entitlements";
import { getPublicPlans } from "@/lib/plans-public";

export const metadata: Metadata = {
  title: "Cennik",
  description:
    "Pakiety Eventro Free, Pro, Business i Enterprise: limity, funkcje i ceny. Wybierz pakiet i załóż konto w kilka minut.",
  alternates: { canonical: "/cennik" },
};

const STEPS = [
  { icon: Package, title: "Wybierz pakiet", text: "Porównaj limity i funkcje poniżej." },
  { icon: Mail, title: "Załóż konto", text: "Podaj e-mail, a wyślemy link do logowania. Hasło nie jest potrzebne." },
  { icon: Building2, title: "Nazwij organizację", text: "Nazwa firmy lub marki widoczna dla uczestników." },
  { icon: CalendarPlus, title: "Utwórz wydarzenie", text: "Strona wydarzenia i rejestracja od razu." },
];

export default async function PricingPage() {
  const plans = await getPublicPlans();
  const testMode = !isBillingEnabled();

  const faq = [
    ...(testMode
      ? [
          {
            q: "Czy w okresie testów coś płacę?",
            a: "Nie. Wybór pakietu jest bezpłatny i nie pobieramy prowizji od sprzedanych biletów. Pakiet działa od razu, z funkcjami i limitami jak w opisie.",
          },
        ]
      : []),
    {
      q: "Jak założyć konto?",
      a: "Kliknij „Wybierz” przy pakiecie i podaj adres e-mail. Wyślemy link do logowania, hasło nie jest potrzebne. Potem nazwiesz organizację i możesz tworzyć pierwsze wydarzenie.",
    },
    {
      q: "Czy mogę zmienić pakiet później?",
      a: testMode
        ? "Tak, w każdej chwili w panelu organizatora, w zakładce „Pakiety”. Zmiana działa od razu."
        : "Tak, w panelu organizatora, w zakładce „Plan i płatności”.",
    },
    {
      q: "Co się stanie, gdy dojdę do limitu?",
      a: "Istniejące wydarzenia i uczestnicy zostają. Po osiągnięciu limitu nie utworzysz kolejnego wydarzenia, a rejestracja na wydarzenie, które ma komplet uczestników z limitu, zostanie zamknięta.",
    },
    {
      q: "Mam już konto. Jak zmienić pakiet?",
      a: "Zaloguj się i wybierz pakiet tutaj albo w panelu, w zakładce „Pakiety”.",
    },
  ];

  return (
    <div className="flex min-h-screen flex-col">
      <MarketingHeader current="/cennik" />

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
          <div className="mx-auto flex max-w-3xl flex-col items-center gap-4 px-4 py-14 text-center sm:py-20">
            <span className="rounded-full border bg-background/70 px-3 py-1 text-xs font-medium text-muted-foreground">
              Cennik
            </span>
            <h1 className="text-4xl font-semibold tracking-tight text-balance sm:text-5xl">
              Pakiet na miarę Twojego wydarzenia
            </h1>
            <p className="max-w-2xl text-lg text-muted-foreground text-balance">
              Od pierwszego spotkania po konferencję z partnerami i grywalizacją. Każdy kolejny pakiet zawiera
              wszystko z poprzedniego.
            </p>
            {testMode && (
              <p className="mt-2 flex items-start gap-2 rounded-2xl border border-primary/30 bg-background/80 px-4 py-3 text-left text-sm">
                <FlaskConical className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden="true" />
                <span>
                  <strong className="font-semibold">Okres testów:</strong> wybór pakietu jest bezpłatny. Pakiet działa
                  od razu po założeniu konta, bez płatności i bez prowizji od biletów.
                </span>
              </p>
            )}
          </div>
        </section>

        <div className="mx-auto flex w-full max-w-6xl flex-col gap-12 px-4 py-12 sm:px-6 sm:py-16">
          <ol aria-label="Jak zacząć" className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {STEPS.map((step, i) => (
              <li key={step.title} className="flex items-start gap-3 rounded-2xl border bg-card p-4">
                <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
                  <step.icon className="size-4" aria-hidden="true" />
                </span>
                <span className="flex flex-col gap-0.5">
                  <span className="text-sm font-semibold">
                    {i + 1}. {step.title}
                  </span>
                  <span className="text-xs text-muted-foreground">{step.text}</span>
                </span>
              </li>
            ))}
          </ol>

          {plans.length === 0 ? (
            <p role="status" className="rounded-2xl border bg-card p-6 text-center text-sm text-muted-foreground">
              Cennik jest chwilowo niedostępny. Spróbuj ponownie za chwilę.
            </p>
          ) : (
            <>
              <section id="pakiety" aria-labelledby="plans-heading" className="flex scroll-mt-20 flex-col gap-4">
                <div>
                  <h2 id="plans-heading" className="text-2xl font-semibold tracking-tight">
                    Wybierz pakiet
                  </h2>
                  <p className="text-sm text-muted-foreground">Ceny netto. Szczegóły każdego pakietu w porównaniu poniżej.</p>
                </div>
                <ul className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
                  {plans.map((plan, index) => (
                    <PlanCard key={plan.key} plan={plan} previous={index > 0 ? plans[index - 1] : null}>
                      {plan.key === "enterprise" ? (
                        <>
                          <Button asChild className={`w-full ${planButtonClass(plan.key)}`}>
                            <Link href="/kontakt?pakiet=enterprise">
                              Porozmawiajmy
                              <ArrowRight className="size-4" aria-hidden="true" />
                            </Link>
                          </Button>
                          {testMode && (
                            <Button asChild variant="outline" className="w-full">
                              <Link href={`/start?plan=${encodeURIComponent(plan.key)}`}>Wypróbuj bezpłatnie</Link>
                            </Button>
                          )}
                        </>
                      ) : (
                        <Button asChild className={`w-full ${planButtonClass(plan.key)}`}>
                          <Link href={`/start?plan=${encodeURIComponent(plan.key)}`}>
                            Wybierz {plan.name}
                            <ArrowRight className="size-4" aria-hidden="true" />
                          </Link>
                        </Button>
                      )}
                    </PlanCard>
                  ))}
                </ul>
              </section>

              <PlanComparison
                plans={plans}
                headingId="compare-heading"
                commissionHint={testMode ? "W okresie testów nie jest pobierana." : undefined}
              />
            </>
          )}

          <section aria-labelledby="faq-heading" className="mx-auto flex w-full max-w-3xl flex-col gap-4">
            <h2 id="faq-heading" className="text-2xl font-semibold tracking-tight">
              Najczęstsze pytania
            </h2>
            <div className="flex flex-col divide-y rounded-2xl border bg-card">
              {faq.map((item) => (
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
          </section>
        </div>
      </main>

      <SiteFooter />
    </div>
  );
}
