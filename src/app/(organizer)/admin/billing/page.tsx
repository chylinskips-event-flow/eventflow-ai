import Link from "next/link";
import { redirect } from "next/navigation";
import {
  CalendarDays,
  Check,
  ChevronLeft,
  CreditCard,
  FlaskConical,
  Info,
  Package,
  Percent,
  RotateCcw,
  Sparkles,
  Tag,
  Users,
  type LucideIcon,
} from "lucide-react";
import { getOwnOrganization } from "@/lib/organizations";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { getEntitlements, getPlanSelection, isBillingEnabled } from "@/lib/entitlements";
import {
  getOrganizationSubscription,
  getPriceIdForPlan,
  getStripe,
  getStripeCustomerId,
  isStripeConfigured,
} from "@/lib/billing";
import { PURCHASABLE_PLAN_KEYS, type BillingInterval } from "@/lib/billing-core";
import { getPublicPlans, type PublicPlan } from "@/lib/plans-public";
import { PlanCard, formatPct, planButtonClass } from "@/components/pricing/plan-card";
import { PlanComparison } from "@/components/pricing/plan-comparison";
import { pluralizePl } from "@/lib/format";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { OrganizerTopBar } from "../organizer-top-bar";
import { clearTestPlan, openPortal, selectTestPlan, setPlatformBranding, startCheckout } from "./actions";
import { getPlatformBrandingSetting } from "@/lib/platform-branding";
import { minPlanForFeature } from "@/lib/entitlements-core";

const STATUS_LABELS: Record<string, string> = {
  trialing: "Okres próbny",
  active: "Aktywna",
  past_due: "Zaległa płatność",
  canceled: "Anulowana",
  incomplete: "Niedokończona",
  unpaid: "Nieopłacona",
};

const ERROR_MESSAGES: Record<string, string> = {
  disabled: "Płatności za platformę są wyłączone.",
  invalid_plan: "Nieprawidłowy pakiet.",
  has_subscription: "Masz już aktywną subskrypcję. Plan zmienisz przez „Zarządzaj subskrypcją”.",
  price_missing: "Ten plan nie ma jeszcze skonfigurowanej ceny w Stripe.",
  no_customer: "Nie masz jeszcze konta rozliczeniowego. Najpierw wybierz plan.",
  stripe: "Nie udało się połączyć ze Stripe. Spróbuj ponownie za chwilę.",
  selection_disabled: "Bezpłatny wybór pakietu jest dostępny tylko w okresie testów.",
  selection_failed: "Nie udało się zapisać wyboru pakietu. Spróbuj ponownie.",
  white_label_unavailable: "Ukrycie oznaczeń Eventro jest dostępne w pakiecie Enterprise.",
  branding_failed: "Nie udało się zapisać ustawienia. Spróbuj ponownie.",
};

const LIVE_STATUSES = new Set(["trialing", "active", "past_due"]);
/** Wydarzenia liczone do limitu planu — jak przy tworzeniu nowego (events/new/actions.ts). */
const ACTIVE_EVENT_STATUSES = ["draft", "published", "live"];

type PriceInfo = { amount: number; currency: string; interval: string | null };
type Usage = { activeEvents: number; biggestEvent: { name: string; attendees: number } | null };

function formatDate(iso: string | null) {
  return iso
    ? new Intl.DateTimeFormat("pl-PL", { dateStyle: "long" }).format(new Date(iso))
    : null;
}

function formatStripePrice(p: PriceInfo) {
  const amount = new Intl.NumberFormat("pl-PL", {
    style: "currency",
    currency: p.currency.toUpperCase(),
  }).format(p.amount / 100);
  const per = p.interval === "year" ? " / rok" : p.interval === "month" ? " / mies." : "";
  return `${amount}${per} netto`;
}

async function getPrice(planKey: string, interval: BillingInterval): Promise<{ id: string; info: PriceInfo | null } | null> {
  const id = await getPriceIdForPlan(planKey, interval);
  if (!id) return null;
  try {
    const price = await getStripe().prices.retrieve(id);
    return {
      id,
      info:
        price.unit_amount != null
          ? { amount: price.unit_amount, currency: price.currency, interval: price.recurring?.interval ?? null }
          : null,
    };
  } catch {
    return { id, info: null };
  }
}

/** Ostrzeżenia, gdy obecne wydarzenia przekraczają limity pakietu (po wyborze działają od razu). */
function limitWarnings(plan: PublicPlan, usage: Usage): string[] {
  const out: string[] = [];
  const maxEvents = plan.limits?.max_events;
  const maxAttendees = plan.limits?.max_attendees_per_event;
  if (maxEvents != null && usage.activeEvents >= maxEvents) {
    out.push(
      `Masz ${usage.activeEvents} ${pluralizePl(usage.activeEvents, ["aktywne wydarzenie", "aktywne wydarzenia", "aktywnych wydarzeń"])}, więc w tym pakiecie nie utworzysz kolejnego.`,
    );
  }
  if (maxAttendees != null && usage.biggestEvent && usage.biggestEvent.attendees >= maxAttendees) {
    out.push(
      `„${usage.biggestEvent.name}” ma ${usage.biggestEvent.attendees} uczestników, więc nowe rejestracje zostaną zamknięte.`,
    );
  }
  return out;
}

export default async function BillingPage({
  searchParams,
}: {
  searchParams: Promise<{ checkout?: string; error?: string; selected?: string; plan?: string; branding?: string }>;
}) {
  const [organization, supabase] = await Promise.all([getOwnOrganization("owner"), createClient()]);
  // Plan i płatności — wyłącznie właściciel organizacji.
  if (!organization) redirect("/admin");

  const { checkout, error, selected, plan: requestedPlan, branding } = await searchParams;
  const billingEnabled = isBillingEnabled();
  const stripeReady = billingEnabled && isStripeConfigured();
  const admin = createAdminClient();

  const [
    {
      data: { user },
    },
    entitlements,
    subscription,
    customerId,
    selection,
    plans,
    { data: activeEvents },
    brandingHidden,
  ] = await Promise.all([
    supabase.auth.getUser(),
    getEntitlements(organization.id),
    billingEnabled ? getOrganizationSubscription(organization.id) : null,
    stripeReady ? getStripeCustomerId(organization.id) : null,
    getPlanSelection(organization.id),
    getPublicPlans(),
    // Wykorzystanie limitów — te same reguły co przy tworzeniu wydarzenia i rejestracji.
    admin
      .from("events")
      .select("id, name")
      .eq("organization_id", organization.id)
      .is("deleted_at", null)
      .in("status", ACTIVE_EVENT_STATUSES),
    getPlatformBrandingSetting(organization.id),
  ]);

  const events = (activeEvents ?? []) as { id: string; name: string }[];
  const attendeeCounts = await Promise.all(
    events.map((e) =>
      admin
        .from("attendees")
        .select("id", { count: "exact", head: true })
        .eq("event_id", e.id)
        .neq("status", "rejected")
        .then(({ count }) => ({ name: e.name, attendees: count ?? 0 })),
    ),
  );
  const usage: Usage = {
    activeEvents: events.length,
    biggestEvent: attendeeCounts.reduce<Usage["biggestEvent"]>(
      (best, e) => (best == null || e.attendees > best.attendees ? e : best),
      null,
    ),
  };

  const hasLiveSubscription = Boolean(
    subscription?.stripe_subscription_id && LIVE_STATUSES.has(subscription.status),
  );
  const prices: Record<string, { monthly: Awaited<ReturnType<typeof getPrice>>; yearly: Awaited<ReturnType<typeof getPrice>> }> = {};
  if (stripeReady) {
    await Promise.all(
      PURCHASABLE_PLAN_KEYS.map(async (key) => {
        const [monthly, yearly] = await Promise.all([getPrice(key, "monthly"), getPrice(key, "yearly")]);
        prices[key] = { monthly, yearly };
      }),
    );
  }

  const testMode = !billingEnabled;
  const awaitingWebhook = checkout === "success" && !hasLiveSubscription;
  const limitsApply = billingEnabled || selection != null;
  const maxEvents = entitlements.limits.max_events;
  const maxAttendees = entitlements.limits.max_attendees_per_event;
  const commission = entitlements.limits.ticket_commission_pct;
  const whiteLabelAllowed = entitlements.features.white_label;
  const whiteLabelPlan = minPlanForFeature(plans, "white_label");
  const selectedName = selected && selected !== "pilot" ? plans.find((p) => p.key === selected)?.name : null;

  return (
    <div className="flex min-h-screen flex-col bg-muted/30">
      <OrganizerTopBar email={user?.email} />

      <main className="mx-auto flex w-full max-w-6xl flex-1 flex-col gap-6 px-4 py-6 sm:px-6 sm:py-8">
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
              {testMode ? <Package className="size-5" aria-hidden="true" /> : <CreditCard className="size-5" aria-hidden="true" />}
            </span>
            <div className="min-w-0">
              <h1 className="text-2xl font-bold tracking-tight">{testMode ? "Pakiety" : "Plan i płatności"}</h1>
              <p className="mt-1 truncate text-sm text-muted-foreground">{organization.name}</p>
            </div>
          </div>
        </div>

        {error && ERROR_MESSAGES[error] && (
          <p role="alert" className="rounded-xl border border-destructive/40 bg-destructive/5 p-3 text-sm text-destructive">
            {ERROR_MESSAGES[error]}
          </p>
        )}
        {selectedName && (
          <p role="status" className="flex items-start gap-2 rounded-xl border border-emerald-300 bg-emerald-50 p-3 text-sm text-emerald-900 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-200">
            <Check className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
            Pakiet {selectedName} jest aktywny. Funkcje i limity działają od teraz.
          </p>
        )}
        {selected === "pilot" && (
          <p role="status" className="flex items-start gap-2 rounded-xl border bg-card p-3 text-sm">
            <Check className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden="true" />
            Przywrócono pełny dostęp pilotażu: wszystkie funkcje bez limitów.
          </p>
        )}
        {awaitingWebhook && (
          <p role="status" className="rounded-xl border bg-card p-3 text-sm">
            Stripe przyjął płatność. Aktywujemy plan po potwierdzeniu (zwykle kilka sekund).
            Odśwież stronę za chwilę.
          </p>
        )}
        {checkout === "cancel" && (
          <p role="status" className="rounded-xl border bg-card p-3 text-sm">
            Płatność anulowana, plan bez zmian.
          </p>
        )}

        {testMode && (
          <div className="flex items-start gap-3 rounded-2xl border border-primary/30 bg-primary/5 p-4 text-sm">
            <FlaskConical className="mt-0.5 size-5 shrink-0 text-primary" aria-hidden="true" />
            <div className="flex flex-col gap-1">
              <p className="font-semibold">Okres testów: wybór pakietu jest bezpłatny</p>
              <p className="text-muted-foreground">
                Wybrany pakiet działa od razu: funkcje i limity są takie jak w opisie poniżej, bez opłat i bez
                prowizji od biletów. Pakiet możesz zmienić w każdej chwili albo wrócić do pełnego dostępu.
              </p>
            </div>
          </div>
        )}

        <section
          aria-labelledby="current-plan"
          className="grid gap-6 rounded-2xl border bg-card p-5 shadow-sm sm:p-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]"
        >
          <div className="flex min-w-0 flex-col gap-3">
            <p id="current-plan" className="text-sm font-medium text-muted-foreground">
              {testMode ? "Aktualny pakiet" : "Aktualny plan"}
            </p>
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-3xl font-bold tracking-tight">
                {limitsApply ? (entitlements.planName ?? "—") : "Pełny dostęp"}
              </span>
              {testMode && <Badge variant={selection ? "indigo" : "secondary"}>{selection ? "Test bez opłat" : "Pilotaż"}</Badge>}
              {subscription && (
                <Badge
                  variant={
                    subscription.status === "past_due"
                      ? "warning"
                      : LIVE_STATUSES.has(subscription.status)
                        ? "success"
                        : "secondary"
                  }
                >
                  {STATUS_LABELS[subscription.status] ?? subscription.status}
                </Badge>
              )}
            </div>
            <p className="text-sm text-muted-foreground">
              {testMode
                ? selection
                  ? "Pakiet wybrany na czas testów. Działa jak docelowy, ale bez opłat."
                  : "Wszystkie funkcje bez opłat i bez limitów. Wybierz pakiet poniżej, żeby sprawdzić, jak działa."
                : entitlements.source === "override"
                  ? "Plan przyznany indywidualnie."
                  : entitlements.source === "subscription"
                    ? "Plan z subskrypcji opłacanej przez Stripe."
                    : "Brak subskrypcji, plan podstawowy."}
            </p>
            {subscription && (
              <ul className="flex flex-col gap-1 text-sm">
                {subscription.status === "trialing" && subscription.trial_ends_at && (
                  <li>Okres próbny do {formatDate(subscription.trial_ends_at)}</li>
                )}
                {subscription.current_period_end && LIVE_STATUSES.has(subscription.status) && (
                  <li>
                    {subscription.cancel_at_period_end
                      ? `Subskrypcja wygaśnie ${formatDate(subscription.current_period_end)}`
                      : `Następne odnowienie ${formatDate(subscription.current_period_end)}`}
                  </li>
                )}
                {subscription.status === "past_due" && (
                  <li className="text-destructive">
                    Ostatnia płatność nie powiodła się. Zaktualizuj kartę w „Zarządzaj subskrypcją”.
                  </li>
                )}
              </ul>
            )}
            {testMode && selection && (
              <form action={clearTestPlan} className="mt-auto pt-1">
                <Button type="submit" variant="outline">
                  <RotateCcw className="size-4" aria-hidden="true" />
                  Wróć do pełnego dostępu
                </Button>
              </form>
            )}
            {stripeReady && customerId && (
              <form action={openPortal} className="mt-auto pt-1">
                <Button type="submit" variant="outline">
                  <CreditCard className="size-4" aria-hidden="true" />
                  Zarządzaj subskrypcją
                </Button>
              </form>
            )}
          </div>

          {limitsApply ? (
            <div className="flex min-w-0 flex-col gap-4 rounded-xl bg-muted/50 p-4">
              <p className="text-sm font-medium">Wykorzystanie</p>
              <UsageRow
                icon={CalendarDays}
                label="Aktywne wydarzenia"
                hint="Szkice, opublikowane i trwające. Zakończone się nie liczą."
                value={usage.activeEvents}
                limit={maxEvents}
              />
              <UsageRow
                icon={Users}
                label="Uczestnicy na wydarzenie"
                hint={
                  usage.biggestEvent && usage.biggestEvent.attendees > 0
                    ? `Najwięcej: ${usage.biggestEvent.name}`
                    : "Limit dotyczy każdego wydarzenia osobno."
                }
                value={usage.biggestEvent?.attendees ?? 0}
                limit={maxAttendees}
              />
              <div className="flex items-center justify-between gap-3 border-t pt-3 text-sm">
                <span className="flex items-center gap-2 text-muted-foreground">
                  <Percent className="size-4" aria-hidden="true" />
                  Prowizja od sprzedanych biletów
                </span>
                <span className="font-semibold tabular-nums">
                  {testMode ? "0% w okresie testów" : commission == null ? "Indywidualnie" : formatPct(commission)}
                </span>
              </div>
            </div>
          ) : (
            <div className="flex items-start gap-3 rounded-xl bg-primary/5 p-4 text-sm">
              <Sparkles className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden="true" />
              <p>
                W czasie pilotażu masz dostęp do wszystkich funkcji: biletów płatnych, identyfikatorów,
                grywalizacji, Business Mixera, panelu partnera i galerii.
              </p>
            </div>
          )}
        </section>

        <section
          id="marka"
          aria-labelledby="branding-heading"
          className="flex scroll-mt-20 flex-col gap-4 rounded-2xl border bg-card p-5 shadow-sm sm:flex-row sm:items-center sm:justify-between sm:p-6"
        >
          <div className="flex min-w-0 items-start gap-3">
            <span className="mt-0.5 flex size-10 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
              <Tag className="size-5" aria-hidden="true" />
            </span>
            <div className="flex min-w-0 flex-col gap-1">
              <h2 id="branding-heading" className="flex flex-wrap items-center gap-2 font-semibold">
                Oznaczenia Eventro
                {brandingHidden && whiteLabelAllowed ? (
                  <Badge variant="success">Ukryte</Badge>
                ) : (
                  <Badge variant="secondary">Widoczne</Badge>
                )}
              </h2>
              <p className="text-sm text-muted-foreground">
                White-label: uczestnicy i partnerzy widzą tylko Twoją markę: tytuły stron wydarzenia bez „Eventro”,
                logo wydarzenia w panelu partnera i na stronie fotografa, maile z nazwą wydarzenia jako nadawcą i bez
                stopki Eventro.
              </p>
              {branding === "hidden" && (
                <p role="status" className="text-sm font-medium text-emerald-700 dark:text-emerald-300">
                  Zapisano. Oznaczenia Eventro są ukryte.
                </p>
              )}
              {branding === "shown" && (
                <p role="status" className="text-sm font-medium text-muted-foreground">
                  Zapisano. Oznaczenia Eventro są widoczne.
                </p>
              )}
              {brandingHidden && !whiteLabelAllowed && (
                <p className="text-sm text-amber-700 dark:text-amber-300">
                  Ustawienie jest zapisane, ale nie działa w obecnym pakiecie.
                </p>
              )}
            </div>
          </div>
          <div className="flex shrink-0 flex-col items-stretch gap-2 sm:items-end">
            {whiteLabelAllowed ? (
              <form action={setPlatformBranding}>
                <input type="hidden" name="hide" value={brandingHidden ? "0" : "1"} />
                <Button type="submit" variant={brandingHidden ? "outline" : "default"} className="w-full sm:w-auto">
                  {brandingHidden ? "Pokaż oznaczenia Eventro" : "Ukryj oznaczenia Eventro"}
                </Button>
              </form>
            ) : (
              <>
                <p className="text-sm text-muted-foreground sm:text-right">
                  Dostępne w pakiecie {whiteLabelPlan ?? "Enterprise"}.
                </p>
                <Button asChild variant="outline" className="w-full sm:w-auto">
                  <Link href="/kontakt?pakiet=enterprise">Porozmawiajmy o Enterprise</Link>
                </Button>
                {brandingHidden && (
                  <form action={setPlatformBranding}>
                    <input type="hidden" name="hide" value="0" />
                    <Button type="submit" variant="ghost" size="sm" className="w-full sm:w-auto">
                      Wyłącz ustawienie
                    </Button>
                  </form>
                )}
              </>
            )}
          </div>
        </section>

        {plans.length > 0 && (
          <section aria-labelledby="plans-heading" className="flex flex-col gap-4">
            <div>
              <h2 id="plans-heading" className="text-lg font-semibold">
                {testMode ? "Wybierz pakiet" : "Plany"}
              </h2>
              <p className="text-sm text-muted-foreground">
                Każdy kolejny pakiet zawiera wszystko z poprzedniego. Ceny netto.
                {testMode && " W okresie testów wybór jest bezpłatny."}
              </p>
            </div>
            <ul className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
              {plans.map((plan, index) => {
                const isCurrent = limitsApply && entitlements.planKey === plan.key;
                const planPrices = prices[plan.key];
                const purchasable = (PURCHASABLE_PLAN_KEYS as readonly string[]).includes(plan.key);
                const previous = index > 0 ? plans[index - 1] : null;
                const isRequested = !isCurrent && requestedPlan === plan.key;
                const warnings = testMode && !isCurrent ? limitWarnings(plan, usage) : [];
                return (
                  <PlanCard
                    key={plan.key}
                    plan={plan}
                    previous={previous}
                    emphasized={isCurrent || isRequested}
                    badge={isCurrent ? (testMode ? "Twój pakiet" : "Twój plan") : isRequested ? "Wybrany w cenniku" : null}
                    warnings={warnings}
                  >
                  {plan.key === "enterprise" && !isCurrent && (
                    <Button asChild className={`w-full ${planButtonClass(plan.key)}`}>
                      <Link href="/kontakt?pakiet=enterprise">Porozmawiajmy o wdrożeniu</Link>
                    </Button>
                  )}
                  {testMode && !isCurrent && (
                    <form action={selectTestPlan}>
                      <input type="hidden" name="plan" value={plan.key} />
                      <Button type="submit" variant={plan.key === "enterprise" ? "outline" : "default"} className="w-full">
                        {plan.key === "enterprise" ? "Wypróbuj bezpłatnie" : `Wybierz ${plan.name}`}
                      </Button>
                    </form>
                  )}
                  {testMode && isCurrent && (
                    <p className="flex items-center justify-center gap-1.5 rounded-md border border-dashed py-2 text-sm text-muted-foreground">
                      <Check className="size-4 text-primary" aria-hidden="true" />
                      Aktywny pakiet
                    </p>
                  )}
                  {purchasable && stripeReady && !hasLiveSubscription && !isCurrent && (
                    <>
                      {planPrices?.monthly && (
                        <form action={startCheckout}>
                          <input type="hidden" name="plan" value={plan.key} />
                          <input type="hidden" name="interval" value="monthly" />
                          <Button type="submit" className={`w-full ${planButtonClass(plan.key)}`}>
                            Wybierz {plan.name}
                            {planPrices.monthly.info ? ` (${formatStripePrice(planPrices.monthly.info)})` : ""}
                          </Button>
                        </form>
                      )}
                      {planPrices?.yearly && (
                        <form action={startCheckout}>
                          <input type="hidden" name="plan" value={plan.key} />
                          <input type="hidden" name="interval" value="yearly" />
                          <Button type="submit" variant="outline" className="w-full">
                            Rocznie
                            {planPrices.yearly.info ? ` (${formatStripePrice(planPrices.yearly.info)})` : ""}
                          </Button>
                        </form>
                      )}
                    </>
                  )}
                  {!testMode && purchasable && hasLiveSubscription && !isCurrent && (
                    <p className="flex items-start gap-1.5 text-xs text-muted-foreground">
                      <Info className="mt-px size-3.5 shrink-0" aria-hidden="true" />
                      Plan zmienisz przez „Zarządzaj subskrypcją”.
                    </p>
                  )}
                  </PlanCard>
                );
              })}
            </ul>
          </section>
        )}

        {plans.length > 0 && (
          <PlanComparison
            plans={plans}
            headingId="compare-heading"
            commissionHint={testMode ? "W okresie testów nie jest pobierana." : undefined}
          />
        )}
      </main>
    </div>
  );
}

function UsageRow({
  icon: Icon,
  label,
  hint,
  value,
  limit,
}: {
  icon: LucideIcon;
  label: string;
  hint: string;
  value: number;
  limit: number | null;
}) {
  const ratio = limit ? Math.min(1, value / limit) : 0;
  const full = limit != null && value >= limit;
  const near = limit != null && !full && ratio >= 0.8;
  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex items-center justify-between gap-3 text-sm">
        <span className="flex min-w-0 items-center gap-2">
          <Icon className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
          {label}
        </span>
        <span className={cn("shrink-0 font-semibold tabular-nums", full && "text-destructive")}>
          {value}
          <span className="font-normal text-muted-foreground"> / {limit == null ? "bez limitu" : limit}</span>
        </span>
      </div>
      {limit != null && (
        <div
          role="meter"
          aria-label={label}
          aria-valuemin={0}
          aria-valuemax={limit}
          aria-valuenow={Math.min(value, limit)}
          className="h-2 overflow-hidden rounded-full bg-background"
        >
          <div
            className={cn("h-full rounded-full", full ? "bg-destructive" : near ? "bg-amber-500" : "bg-primary")}
            style={{ width: `${Math.max(ratio * 100, value > 0 ? 3 : 0)}%` }}
          />
        </div>
      )}
      <p className="line-clamp-2 text-xs text-muted-foreground">
        {full ? "Limit wykorzystany. Przejdź na wyższy pakiet, aby dodać więcej." : hint}
      </p>
    </div>
  );
}
