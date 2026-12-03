import type { Metadata } from "next";
import { Check, Clock, Mail } from "lucide-react";
import { LegalFooter } from "@/components/legal-footer";
import { MarketingHeader } from "@/components/marketing-header";
import { planTheme } from "@/components/pricing/plan-theme";
import { EMAIL_REPLY_TO } from "@/lib/email/config";
import { PLAN_CATALOG } from "@/lib/plan-catalog";
import { getPublicPlans } from "@/lib/plans-public";
import { createClient } from "@/lib/supabase/server";
import { cn } from "@/lib/utils";
import { InquiryForm } from "./inquiry-form";

export const metadata: Metadata = {
  title: "Kontakt",
  description: "Porozmawiajmy o wdrożeniu Eventro: pakiet Enterprise, własna marka, warunki i wsparcie przy pierwszym wydarzeniu.",
  alternates: { canonical: "/kontakt" },
};

export default async function ContactPage({ searchParams }: { searchParams: Promise<{ pakiet?: string }> }) {
  const [{ pakiet }, plans] = await Promise.all([searchParams, getPublicPlans()]);
  const plan = plans.find((p) => p.key === pakiet) ?? null;

  let email: string | null = null;
  try {
    const { data } = await (await createClient()).auth.getUser();
    email = data.user?.email ?? null;
  } catch {
    email = null;
  }

  // Zawartość pakietu z bazy: gotowe funkcje i te w przygotowaniu (bez obietnic spoza katalogu).
  const features = PLAN_CATALOG.flatMap((g) => g.features);
  const included = plan ? features.filter((f) => plan.features?.[f.key] === true) : [];
  const ready = included.filter((f) => f.ready);
  const planned = included.filter((f) => !f.ready);
  const theme = plan ? planTheme(plan.key) : null;
  const attendees = plan?.limits?.max_attendees_per_event;
  const events = plan?.limits?.max_events;
  const commission = plan?.limits?.ticket_commission_pct;

  return (
    <div className="flex min-h-screen flex-col">
      <MarketingHeader current="/kontakt" />

      <main className="flex-1">
        <div className="mx-auto grid w-full max-w-6xl gap-10 px-4 py-12 sm:px-6 sm:py-16 lg:grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)] lg:gap-14">
          <div className="flex flex-col gap-6">
            <div className="flex flex-col gap-3">
              <span className="w-fit rounded-full border bg-background/70 px-3 py-1 text-xs font-medium text-muted-foreground">
                {plan ? `Pakiet ${plan.name}` : "Kontakt"}
              </span>
              <h1 className="text-4xl font-semibold tracking-tight text-balance">
                {plan ? `Porozmawiajmy o pakiecie ${plan.name}` : "Porozmawiajmy"}
              </h1>
              <p className="text-lg text-muted-foreground text-balance">
                {plan
                  ? "Opowiedz o swoich wydarzeniach — ustalimy zakres, warunki i cenę dopasowaną do skali."
                  : "Napisz, czego potrzebujesz — odpowiemy mailowo."}
              </p>
            </div>

            {plan && theme && (
              <section aria-labelledby="plan-scope" className="flex flex-col gap-4 rounded-2xl border bg-card p-5">
                <div className="flex items-center gap-3">
                  <span className={cn("flex size-10 items-center justify-center rounded-xl", theme.tile)}>
                    <theme.icon className="size-5" aria-hidden="true" />
                  </span>
                  <h2 id="plan-scope" className="font-semibold">
                    Co zawiera {plan.name}
                  </h2>
                </div>
                <ul className="flex flex-col gap-2 text-sm">
                  <li className="flex gap-2">
                    <Check className={cn("mt-0.5 size-4 shrink-0", theme.check)} aria-hidden="true" />
                    {attendees == null ? "Bez limitu uczestników" : `Do ${attendees} uczestników na wydarzenie`}
                    {" · "}
                    {events == null ? "bez limitu wydarzeń" : `do ${events} aktywnych wydarzeń`}
                  </li>
                  {commission == null && (
                    <li className="flex gap-2">
                      <Check className={cn("mt-0.5 size-4 shrink-0", theme.check)} aria-hidden="true" />
                      Prowizja od biletów ustalana indywidualnie
                    </li>
                  )}
                  {ready.map((f) => (
                    <li key={f.key} className="flex gap-2">
                      <Check className={cn("mt-0.5 size-4 shrink-0", theme.check)} aria-hidden="true" />
                      {f.title}
                    </li>
                  ))}
                </ul>
                {planned.length > 0 && (
                  <div className="flex flex-col gap-2 border-t pt-4 text-sm">
                    <p className="flex items-center gap-2 font-medium">
                      <Clock className="size-4 text-muted-foreground" aria-hidden="true" />
                      W przygotowaniu
                    </p>
                    <p className="text-muted-foreground">
                      {planned.map((f) => f.title).join(", ")}. Zaznacz w formularzu, czego potrzebujesz — ustalimy termin.
                    </p>
                  </div>
                )}
              </section>
            )}

            <p className="flex items-center gap-2 text-sm text-muted-foreground">
              <Mail className="size-4 shrink-0" aria-hidden="true" />
              Wolisz mailem? Napisz na{" "}
              <a href={`mailto:${EMAIL_REPLY_TO}`} className="font-medium text-foreground underline underline-offset-4">
                {EMAIL_REPLY_TO}
              </a>
            </p>
          </div>

          <InquiryForm plan={plan?.key ?? null} defaultEmail={email} />
        </div>
      </main>

      <LegalFooter />
    </div>
  );
}
