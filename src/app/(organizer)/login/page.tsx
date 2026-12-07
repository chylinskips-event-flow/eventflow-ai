import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { isBillingEnabled } from "@/lib/entitlements";
import { planPriceNote } from "@/lib/plan-catalog";
import { findPublicPlan } from "@/lib/plans-public";
import { startNextPath } from "@/lib/start-flow";
import { LoginForm } from "./login-form";
import { enabledOAuthProviders } from "@/lib/oauth-providers";

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ plan?: string; blad?: string }>;
}) {
  const [{ plan: planParam, blad }, supabase] = await Promise.all([searchParams, createClient()]);
  // Pakiet wybrany na cenniku (?plan=) — sprawdzany w bazie, nieznany = zwykłe logowanie.
  const plan = await findPublicPlan(planParam);
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (user) {
    redirect(plan ? startNextPath(plan.key) : "/admin");
  }

  return (
    <LoginForm
      providers={enabledOAuthProviders()}
      providerError={blad === "sso"}
      plan={
        plan
          ? { key: plan.key, name: plan.name, price: planPriceNote(plan, !isBillingEnabled()) }
          : null
      }
    />
  );
}
