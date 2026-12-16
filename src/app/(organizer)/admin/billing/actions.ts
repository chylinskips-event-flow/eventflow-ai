"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { invalidatePublicOrg } from "@/lib/public-event-tags";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { getOwnOrganization } from "@/lib/organizations";
import { getOrigin } from "@/lib/request-origin";
import { hasFeature, isBillingEnabled } from "@/lib/entitlements";
import {
  createSubscriptionCheckout,
  getOrCreateStripeCustomer,
  getOrganizationSubscription,
  getPriceIdForPlan,
  getStripe,
  getStripeCustomerId,
  getTrialDays,
  isStripeConfigured,
} from "@/lib/billing";
import { isPurchasablePlanKey, type BillingInterval } from "@/lib/billing-core";

const BILLING_PATH = "/admin/billing";
const LIVE_STATUSES = new Set(["trialing", "active", "past_due"]);

function fail(code: string): never {
  redirect(`${BILLING_PATH}?error=${code}`);
}

/** Checkout subskrypcji — tylko właściciel organizacji; plan i cena ustalane serwerowo. */
export async function startCheckout(formData: FormData): Promise<void> {
  if (!isBillingEnabled() || !isStripeConfigured()) fail("disabled");

  // Plan i płatności — wyłącznie właściciel organizacji.
  const organization = await getOwnOrganization("owner");
  if (!organization) redirect("/admin");

  const planKey = formData.get("plan");
  const interval: BillingInterval =
    formData.get("interval") === "yearly" ? "yearly" : "monthly";
  if (!isPurchasablePlanKey(planKey)) fail("invalid_plan");

  const current = await getOrganizationSubscription(organization.id);
  if (current?.stripe_subscription_id && LIVE_STATUSES.has(current.status)) {
    // Zmiana planu istniejącej subskrypcji idzie przez Customer Portal.
    fail("has_subscription");
  }

  const priceId = await getPriceIdForPlan(planKey, interval);
  if (!priceId) fail("price_missing");

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  let url: string | null = null;
  let alreadySubscribed = false;
  try {
    const customerId = await getOrCreateStripeCustomer({
      id: organization.id,
      name: organization.name,
      email: organization.billing_email ?? user?.email ?? null,
    });
    // Trial tylko przy pierwszej subskrypcji organizacji.
    const trialDays = current ? 0 : await getTrialDays(planKey);
    const origin = getOrigin(await headers());

    // Sprawdza subskrypcje w Stripe, ponownie używa otwartej sesji i stosuje klucz
    // idempotencji — równoległe Checkouty nie dają drugiej subskrypcji.
    const result = await createSubscriptionCheckout({
      organizationId: organization.id,
      customerId,
      planKey,
      priceId,
      trialDays,
      successUrl: `${origin}${BILLING_PATH}?checkout=success`,
      cancelUrl: `${origin}${BILLING_PATH}?checkout=cancel`,
    });
    if (result.kind === "has_subscription") alreadySubscribed = true;
    else url = result.url;
  } catch (err) {
    console.error(
      "[billing] checkout session failed:",
      err instanceof Error ? err.message : err,
    );
    fail("stripe");
  }

  // Subskrypcja istnieje już w Stripe, choć webhook mógł jeszcze nie dotrzeć.
  if (alreadySubscribed) fail("has_subscription");
  if (!url) fail("stripe");
  redirect(url);
}

/** Customer Portal — zmiana planu/karty, anulowanie, faktury. */
export async function openPortal(): Promise<void> {
  if (!isBillingEnabled() || !isStripeConfigured()) fail("disabled");

  const organization = await getOwnOrganization("owner");
  if (!organization) redirect("/admin");

  const customerId = await getStripeCustomerId(organization.id);
  if (!customerId) fail("no_customer");

  let url: string | null = null;
  try {
    const origin = getOrigin(await headers());
    const session = await getStripe().billingPortal.sessions.create({
      customer: customerId,
      return_url: `${origin}${BILLING_PATH}`,
    });
    url = session.url;
  } catch (err) {
    console.error(
      "[billing] portal session failed:",
      err instanceof Error ? err.message : err,
    );
    fail("stripe");
  }

  if (!url) fail("stripe");
  redirect(url);
}

/**
 * Wybór pakietu na czas testów — bez płatności, tylko przy wyłączonym billingu.
 * Pakiet obowiązuje od razu (funkcje i limity), zmiana i powrót do pełnego dostępu w każdej chwili.
 */
export async function selectTestPlan(formData: FormData): Promise<void> {
  if (isBillingEnabled()) fail("selection_disabled");
  const organization = await getOwnOrganization("owner");
  if (!organization) redirect("/admin");

  const planKey = formData.get("plan");
  if (typeof planKey !== "string" || !planKey) fail("invalid_plan");

  const admin = createAdminClient();
  const { data: plan } = await admin
    .from("plans")
    .select("key")
    .eq("key", planKey)
    .eq("is_active", true)
    .maybeSingle();
  if (!plan) fail("invalid_plan");

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  const { error } = await admin
    .from("plan_selections")
    .upsert(
      { organization_id: organization.id, plan_key: planKey, selected_by: user?.id ?? null },
      { onConflict: "organization_id" },
    );
  if (error) {
    console.error("[billing] plan selection failed:", error.message);
    fail("selection_failed");
  }
  invalidatePublicOrg(organization.id);
  revalidatePath("/admin", "layout");
  redirect(`${BILLING_PATH}?selected=${encodeURIComponent(planKey)}`);
}

/** Powrót do pełnego dostępu pilotażu — usuwa wybór pakietu. */
export async function clearTestPlan(): Promise<void> {
  if (isBillingEnabled()) fail("selection_disabled");
  const organization = await getOwnOrganization("owner");
  if (!organization) redirect("/admin");
  const { error } = await createAdminClient()
    .from("plan_selections")
    .delete()
    .eq("organization_id", organization.id);
  if (error) {
    console.error("[billing] plan selection clear failed:", error.message);
    fail("selection_failed");
  }
  invalidatePublicOrg(organization.id);
  revalidatePath("/admin", "layout");
  redirect(`${BILLING_PATH}?selected=pilot`);
}

/**
 * White-label: ukrycie / przywrócenie oznaczeń Eventro dla uczestników i partnerów.
 * Ukrycie wymaga funkcji white_label w pakiecie; przywrócenie działa zawsze.
 */
export async function setPlatformBranding(formData: FormData): Promise<void> {
  const organization = await getOwnOrganization("owner");
  if (!organization) redirect("/admin");
  const hide = formData.get("hide") === "1";
  if (hide && !(await hasFeature(organization.id, "white_label"))) fail("white_label_unavailable");

  const { error } = await createAdminClient()
    .from("organizations")
    .update({ hide_platform_branding: hide })
    .eq("id", organization.id);
  if (error) {
    console.error("[billing] branding update failed:", error.message);
    fail("branding_failed");
  }
  invalidatePublicOrg(organization.id);
  revalidatePath("/admin", "layout");
  redirect(`${BILLING_PATH}?branding=${hide ? "hidden" : "shown"}#marka`);
}
