import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { getCurrentMembership } from "@/lib/organizations";
import { getPartnerAccountStatus } from "@/lib/partner-portal";
import { Building2, ChevronRight, Handshake } from "lucide-react";
import { AuthShell } from "@/components/auth-shell";
import { isBillingEnabled } from "@/lib/entitlements";
import { planPriceNote } from "@/lib/plan-catalog";
import { findPublicPlan } from "@/lib/plans-public";
import { OnboardingForm } from "./form";

/** Jawny wybór „zakładam organizację” z ekranu wyboru konta partnera. */
const ORGANIZER_CHOICE_PARAM = "as";
const ORGANIZER_CHOICE_VALUE = "organizer";

export default async function OnboardingPage({
  searchParams,
}: {
  searchParams?: Promise<{ [key: string]: string | string[] | undefined }>;
} = {}) {
  // Konto z organizacją (własną albo jako członek zespołu) idzie do panelu.
  const organization = await getCurrentMembership();

  if (organization) {
    redirect("/admin");
  }

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    redirect("/login");
  }

  const params = (await searchParams) ?? {};
  const choseOrganizer = params[ORGANIZER_CHOICE_PARAM] === ORGANIZER_CHOICE_VALUE;
  // Pakiet wybrany na cenniku — przechodzi przez onboarding do zapisu przy tworzeniu organizacji.
  const plan = await findPublicPlan(params.plan);
  const planProp = plan ? { key: plan.key, name: plan.name, price: planPriceNote(plan, !isBillingEnabled()) } : null;

  // Konto partnera (także z cofniętym dostępem) trafia tu m.in. z /admin (middleware) i z
  // /auth/callback bez parametru next. Nie przekierowujemy automatycznie na /partner (stamtąd
  // link „panel organizatora” wracał tutaj — pętla), tylko dajemy wybór: panel partnera albo
  // założenie własnej organizacji. Dostęp partnera pozostaje bez zmian.
  if (!choseOrganizer) {
    const partnerStatus = await getPartnerAccountStatus({ id: user.id, email: user.email ?? "" });
    if (partnerStatus !== "none") {
      return (
        <PartnerOrOrganizerChoice email={user.email ?? ""} revoked={partnerStatus !== "active"} planKey={plan?.key ?? null} />
      );
    }
  }

  return <OnboardingForm email={user.email ?? ""} plan={planProp} />;
}

function PartnerOrOrganizerChoice({
  email,
  revoked,
  planKey,
}: {
  email: string;
  revoked: boolean;
  planKey: string | null;
}) {
  return (
    <AuthShell
      title="To konto jest powiązane z panelem partnera"
      description={
        <>
          {revoked
            ? "Dostęp partnera dla tego adresu wygasł lub został cofnięty."
            : "Ten adres ma dostęp do panelu partnera wydarzenia."}{" "}
          Możesz też założyć własną organizację i tworzyć wydarzenia jako organizator.
        </>
      }
      footer={
        email ? (
          <>
            Zalogowano jako <span className="break-all font-medium text-foreground">{email}</span>.
          </>
        ) : null
      }
    >
      <div className="flex flex-col gap-3">
        <Link
          href={`/onboarding?${ORGANIZER_CHOICE_PARAM}=${ORGANIZER_CHOICE_VALUE}${planKey ? `&plan=${encodeURIComponent(planKey)}` : ""}`}
          className="group flex items-center gap-3 rounded-2xl border p-4 transition-colors hover:border-primary/50 hover:bg-primary/5"
        >
          <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
            <Building2 className="size-5" aria-hidden="true" />
          </span>
          <span className="flex min-w-0 flex-1 flex-col">
            <span className="font-medium">Załóż organizację</span>
            <span className="text-sm text-muted-foreground">Twórz własne wydarzenia jako organizator.</span>
          </span>
          <ChevronRight className="size-4 text-muted-foreground transition-transform group-hover:translate-x-0.5" aria-hidden="true" />
        </Link>
        <Link
          href="/partner"
          className="group flex items-center gap-3 rounded-2xl border p-4 transition-colors hover:border-primary/50 hover:bg-primary/5"
        >
          <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-muted text-foreground">
            <Handshake className="size-5" aria-hidden="true" />
          </span>
          <span className="flex min-w-0 flex-1 flex-col">
            <span className="font-medium">Przejdź do panelu partnera</span>
            <span className="text-sm text-muted-foreground">Stoisko, materiały i leady z wydarzenia.</span>
          </span>
          <ChevronRight className="size-4 text-muted-foreground transition-transform group-hover:translate-x-0.5" aria-hidden="true" />
        </Link>
      </div>
    </AuthShell>
  );
}
