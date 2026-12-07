import Link from "next/link";
import { redirect } from "next/navigation";
import { ChevronLeft, UserCog } from "lucide-react";
import { createClient } from "@/lib/supabase/server";
import { hasVerifiedTotp } from "@/lib/mfa-core";
import { getCurrentMembership } from "@/lib/organizations";
import { ORG_ROLE_DESCRIPTION, ORG_ROLE_LABEL } from "@/lib/org-roles";
import { Badge } from "@/components/ui/badge";
import { LeaveTeamButton } from "./leave-team-button";
import { OrganizerTopBar } from "../organizer-top-bar";
import { TwoFactorPanel } from "./two-factor-panel";

export const metadata = { title: "Konto i bezpieczeństwo" };

/** Konto organizatora: adres logowania i weryfikacja dwuetapowa (2FA). */
export default async function AccountPage() {
  const supabase = await createClient();
  const [
    {
      data: { user },
    },
    membership,
  ] = await Promise.all([supabase.auth.getUser(), getCurrentMembership()]);
  if (!user) redirect("/login");
  const enabled = hasVerifiedTotp(user.factors);

  return (
    <div className="flex min-h-screen flex-col bg-muted/30">
      <OrganizerTopBar email={user.email} />
      <main className="mx-auto flex w-full max-w-3xl flex-1 flex-col gap-6 px-4 py-6 sm:px-6 sm:py-8">
        <div className="flex flex-col gap-3">
          <Link
            href="/admin"
            className="inline-flex w-fit items-center gap-1 rounded-md text-sm text-muted-foreground transition-colors hover:text-foreground"
          >
            <ChevronLeft className="size-4" aria-hidden="true" />
            Twoje wydarzenia
          </Link>
          <div className="flex items-start gap-3">
            <span className="mt-0.5 flex size-10 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
              <UserCog className="size-5" aria-hidden="true" />
            </span>
            <div className="min-w-0">
              <h1 className="text-2xl font-bold tracking-tight">Konto i bezpieczeństwo</h1>
              <p className="mt-1 text-sm text-muted-foreground">Ustawienia logowania do panelu organizatora.</p>
            </div>
          </div>
        </div>

        <section className="flex flex-col gap-1 rounded-2xl border bg-card p-5 shadow-sm">
          <h2 className="text-base font-semibold">Adres e-mail</h2>
          <p className="break-all text-sm">{user.email}</p>
          <p className="text-sm text-muted-foreground">
            Na ten adres wysyłamy linki logowania. Ten sam adres obowiązuje przy logowaniu kontem Google lub Microsoft.
          </p>
        </section>

        {membership && (
          <section className="flex flex-col gap-2 rounded-2xl border bg-card p-5 shadow-sm">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-base font-semibold">Organizacja</h2>
              <Badge variant={membership.role === "owner" ? "default" : "secondary"}>{ORG_ROLE_LABEL[membership.role]}</Badge>
            </div>
            <p className="text-sm font-medium">{membership.organization.name}</p>
            <p className="text-sm text-muted-foreground">{ORG_ROLE_DESCRIPTION[membership.role]}</p>
            {membership.role !== "owner" && <LeaveTeamButton organizationName={membership.organization.name} />}
          </section>
        )}

        <TwoFactorPanel enabled={enabled} />
      </main>
    </div>
  );
}
