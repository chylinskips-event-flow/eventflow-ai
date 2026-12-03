import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { isBillingEnabled } from "@/lib/entitlements";
import { planPriceNote } from "@/lib/plan-catalog";
import { findPublicPlan } from "@/lib/plans-public";
import { startNextPath } from "@/lib/start-flow";
import { LoginForm } from "./login-form";

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ plan?: string }>;
}) {
  const [{ plan: planParam }, supabase] = await Promise.all([searchParams, createClient()]);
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
      plan={
        plan
          ? { key: plan.key, name: plan.name, price: planPriceNote(plan, !isBillingEnabled()) }
          : null
      }
    />
  );
}
