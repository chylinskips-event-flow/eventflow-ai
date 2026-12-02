import Link from "next/link";
import { redirect } from "next/navigation";
import {
  CalendarDays,
  Check,
  ChevronLeft,
  CreditCard,
  Info,
  Percent,
  Sparkles,
  Users,
  type LucideIcon,
} from "lucide-react";
import { getOwnOrganization } from "@/lib/organizations";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import {
  FEATURE_KEYS,
  FEATURE_LABELS,
  getEntitlements,
  isBillingEnabled,
} from "@/lib/entitlements";
import {
  getOrganizationSubscription,
  getPriceIdForPlan,
  getStripe,
  getStripeCustomerId,
  isStripeConfigured,
} from "@/lib/billing";
import { PURCHASABLE_PLAN_KEYS, type BillingInterval } from "@/lib/billing-core";
import { pluralizePl } from "@/lib/format";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { OrganizerTopBar } from "../organizer-top-bar";
import { openPortal, startCheckout } from "./actions";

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
  invalid_plan: "Nieprawidłowy plan.",
  has_subscription: "Masz już aktywną subskrypcję — zmień plan przez „Zarządzaj subskrypcją”.",
  price_missing: "Ten plan nie ma jeszcze skonfigurowanej ceny w Stripe.",
  no_customer: "Nie masz jeszcze konta rozliczeniowego — najpierw wybierz plan.",
  stripe: "Nie udało się połączyć ze Stripe. Spróbuj ponownie za chwilę.",
};

const LIVE_STATUSES = new Set(["trialing", "active", "past_due"]);
/** Wydarzenia liczone do limitu planu — jak przy tworzeniu nowego (events/new/actions.ts). */
const ACTIVE_EVENT_STATUSES = ["draft", "published", "live"];

type PlanRow = {
  key: string;
  name: string;
  sort_order: number;
  is_active: boolean;
  features: Record<string, boolean> | null;
  limits: Record<string, number | null> | null;
};

type PriceInfo = { amount: number; currency: string; interval: string | null };

function formatDate(iso: string | null) {
  return iso
    ? new Intl.DateTimeFormat("pl-PL", { dateStyle: "long" }).format(new Date(iso))
    : null;
}

function formatPrice(p: PriceInfo) {
  const amount = new Intl.NumberFormat("pl-PL", {
    style: "currency",
    currency: p.currency.toUpperCase(),
  }).format(p.amount / 100);
  const per = p.interval === "year" ? " / rok" : p.interval === "month" ? " / mies." : "";
  return `${amount}${per} netto`;
}

function formatPct(value: number) {
  return `${new Intl.NumberFormat("pl-PL", { maximumFractionDigits: 2 }).format(value)}%`;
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

/** Limity planu w krótkiej formie — kafelki na karcie planu. */
function planLimits(plan: PlanRow): { icon: LucideIcon; text: string }[] {
  const attendees = plan.limits?.max_attendees_per_event;
  const events = plan.limits?.max_events;
  const commission = plan.limits?.ticket_commission_pct;
  const rows: { icon: LucideIcon; text: string }[] = [
    {
      icon: Users,
      text: attendees == null ? "Uczestnicy bez limitu" : `Do ${attendees} uczestników na wydarzenie`,
    },
    {
      icon: CalendarDays,
      text:
        events == null
          ? "Wydarzenia bez limitu"
          : `Do ${events} ${pluralizePl(events, ["aktywnego wydarzenia", "aktywnych wydarzeń", "aktywnych wydarzeń"])}`,
    },
  ];
  rows.push({
    icon: Percent,
    text:
      commission == null
        ? "Prowizja ustalana indywidualnie"
        : commission === 0
          ? "Bez prowizji od biletów"
          : `Prowizja od biletów ${formatPct(commission)}`,
  });
  return rows;
}

export default async function BillingPage({
  searchParams,
}: {
  searchParams: Promise<{ checkout?: string; error?: string }>;
}) {
  const [organization, supabase] = await Promise.all([getOwnOrganization(), createClient()]);
  if (!organization) redirect("/onboarding");

  const { checkout, error } = await searchParams;
  const billingEnabled = isBillingEnabled();
  const stripeReady = billingEnabled && isStripeConfigured();

  const [
    {
      data: { user },
    },
    entitlements,
    subscription,
    customerId,
  ] = await Promise.all([
    supabase.auth.getUser(),
    getEntitlements(organization.id),
    billingEnabled ? getOrganizationSubscription(organization.id) : null,
    stripeReady ? getStripeCustomerId(organization.id) : null,
  ]);

  const hasLiveSubscription = Boolean(
    subscription?.stripe_subscription_id && LIVE_STATUSES.has(subscription.status),
  );

  let plans: PlanRow[] = [];
  const prices: Record<string, { monthly: Awaited<ReturnType<typeof getPrice>>; yearly: Awaited<ReturnType<typeof getPrice>> }> = {};
  let usage: { activeEvents: number; biggestEvent: { name: string; attendees: number } | null } | null = null;
  if (billingEnabled) {
    const admin = createAdminClient();
    const [{ data }, { data: activeEvents }] = await Promise.all([
      admin
        .from("plans")
        .select("key, name, sort_order, is_active, features, limits")
        .eq("is_active", true)
        .order("sort_order", { ascending: true }),
      // Wykorzystanie limitów — te same reguły co przy tworzeniu wydarzenia i rejestracji.
      admin
        .from("events")
        .select("id, name")
        .eq("organization_id", organization.id)
        .is("deleted_at", null)
        .in("status", ACTIVE_EVENT_STATUSES),
    ]);
    plans = (data ?? []) as PlanRow[];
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
    usage = {
      activeEvents: events.length,
      biggestEvent: attendeeCounts.reduce<{ name: string; attendees: number } | null>(
        (best, e) => (best == null || e.attendees > best.attendees ? e : best),
        null,
      ),
    };
    if (stripeReady) {
      await Promise.all(
        PURCHASABLE_PLAN_KEYS.map(async (key) => {
          const [monthly, yearly] = await Promise.all([
            getPrice(key, "monthly"),
            getPrice(key, "yearly"),
          ]);
          prices[key] = { monthly, yearly };
        }),
      );
    }
  }

  const awaitingWebhook = checkout === "success" && !hasLiveSubscription;
  const maxEvents = entitlements.limits.max_events;
  const maxAttendees = entitlements.limits.max_attendees_per_event;
  const commission = entitlements.limits.ticket_commission_pct;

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
              <CreditCard className="size-5" aria-hidden="true" />
            </span>
            <div className="min-w-0">
              <h1 className="text-2xl font-bold tracking-tight">Plan i płatności</h1>
              <p className="mt-1 truncate text-sm text-muted-foreground">{organization.name}</p>
            </div>
          </div>
        </div>

        {error && ERROR_MESSAGES[error] && (
          <p role="alert" className="rounded-xl border border-destructive/40 bg-destructive/5 p-3 text-sm text-destructive">
            {ERROR_MESSAGES[error]}
          </p>
        )}
        {awaitingWebhook && (
          <p role="status" className="rounded-xl border bg-card p-3 text-sm">
            Płatność przyjęta przez Stripe — aktywujemy plan po potwierdzeniu (zwykle kilka sekund).
            Odśwież stronę za chwilę.
          </p>
        )}
        {checkout === "cancel" && (
          <p role="status" className="rounded-xl border bg-card p-3 text-sm">
            Płatność anulowana — plan bez zmian.
          </p>
        )}

        <section
          aria-labelledby="current-plan"
          className="grid gap-6 rounded-2xl border bg-card p-5 shadow-sm sm:p-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]"
        >
          <div className="flex min-w-0 flex-col gap-3">
            <p id="current-plan" className="text-sm font-medium text-muted-foreground">
              Aktualny plan
            </p>
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-3xl font-bold tracking-tight">
                {billingEnabled ? (entitlements.planName ?? "—") : "Pełny dostęp"}
              </span>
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
              {!billingEnabled
                ? "Pilotaż — wszystkie funkcje bez opłat i bez limitów."
                : entitlements.source === "override"
                  ? "Plan przyznany indywidualnie."
                  : entitlements.source === "subscription"
                    ? "Plan z subskrypcji opłacanej przez Stripe."
                    : "Brak subskrypcji — plan podstawowy."}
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
                    Ostatnia płatność nie powiodła się — zaktualizuj kartę w „Zarządzaj subskrypcją”.
                  </li>
                )}
              </ul>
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

          {usage ? (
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
                  {commission == null ? "Indywidualnie" : formatPct(commission)}
                </span>
              </div>
            </div>
          ) : (
            <div className="flex items-start gap-3 rounded-xl bg-primary/5 p-4 text-sm">
              <Sparkles className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden="true" />
              <p>
                W czasie pilotażu masz dostęp do wszystkich funkcji — biletów płatnych, identyfikatorów,
                grywalizacji, Business Mixera i galerii. O zmianach w cenniku poinformujemy z wyprzedzeniem.
              </p>
            </div>
          )}
        </section>

        {billingEnabled && plans.length > 0 && (
          <section aria-labelledby="plans-heading" className="flex flex-col gap-4">
            <div>
              <h2 id="plans-heading" className="text-lg font-semibold">
                Plany
              </h2>
              <p className="text-sm text-muted-foreground">
                Każdy kolejny plan zawiera wszystko z poprzedniego. Ceny netto.
              </p>
            </div>
            <ul className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
              {plans.map((plan, index) => {
                const isCurrent = entitlements.planKey === plan.key;
                const planPrices = prices[plan.key];
                const purchasable = (PURCHASABLE_PLAN_KEYS as readonly string[]).includes(plan.key);
                const previous = index > 0 ? plans[index - 1] : null;
                // Tylko to, czego nie ma w planie niżej — bez powtarzania tej samej listy w każdej karcie.
                const features = FEATURE_KEYS.filter(
                  (k) => plan.features?.[k] && !(previous?.features?.[k] ?? false),
                );
                const price =
                  plan.key === "free"
                    ? "0 zł"
                    : plan.key === "enterprise"
                      ? "Wycena indywidualna"
                      : planPrices?.monthly?.info
                        ? formatPrice(planPrices.monthly.info)
                        : "Cena wkrótce";
                return (
                  <li
                    key={plan.key}
                    aria-current={isCurrent ? "true" : undefined}
                    className={cn(
                      "relative flex flex-col gap-4 rounded-2xl border bg-card p-5 shadow-sm",
                      isCurrent && "border-primary ring-2 ring-primary/20",
                    )}
                  >
                    <div className="flex flex-col gap-1">
                      <div className="flex items-center justify-between gap-2">
                        <h3 className="text-base font-semibold">{plan.name}</h3>
                        {isCurrent && <Badge variant="indigo">Twój plan</Badge>}
                      </div>
                      <p className="text-xl font-bold tracking-tight">{price}</p>
                    </div>

                    <ul className="flex flex-col gap-2 rounded-xl bg-muted/50 p-3 text-sm">
                      {planLimits(plan).map(({ icon: Icon, text }) => (
                        <li key={text} className="flex items-start gap-2">
                          <Icon className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                          {text}
                        </li>
                      ))}
                    </ul>

                    {features.length > 0 && (
                      <div className="flex flex-col gap-2">
                        <p className="text-xs font-medium text-muted-foreground">
                          {previous ? `Wszystko z ${previous.name}, a także:` : "Zawiera:"}
                        </p>
                        <ul className="flex flex-col gap-1.5 text-sm">
                          {features.map((k) => (
                            <li key={k} className="flex gap-2">
                              <Check className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden="true" />
                              {FEATURE_LABELS[k]}
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}

                    <div className="mt-auto flex flex-col gap-2 pt-1">
                      {purchasable && stripeReady && !hasLiveSubscription && !isCurrent && (
                        <>
                          {planPrices?.monthly && (
                            <form action={startCheckout}>
                              <input type="hidden" name="plan" value={plan.key} />
                              <input type="hidden" name="interval" value="monthly" />
                              <Button type="submit" className="w-full">
                                Wybierz {plan.name}
                              </Button>
                            </form>
                          )}
                          {planPrices?.yearly && (
                            <form action={startCheckout}>
                              <input type="hidden" name="plan" value={plan.key} />
                              <input type="hidden" name="interval" value="yearly" />
                              <Button type="submit" variant="outline" className="w-full">
                                Rocznie
                                {planPrices.yearly.info ? ` — ${formatPrice(planPrices.yearly.info)}` : ""}
                              </Button>
                            </form>
                          )}
                        </>
                      )}
                      {purchasable && hasLiveSubscription && !isCurrent && (
                        <p className="flex items-start gap-1.5 text-xs text-muted-foreground">
                          <Info className="mt-px size-3.5 shrink-0" aria-hidden="true" />
                          Zmiana planu — przez „Zarządzaj subskrypcją”.
                        </p>
                      )}
                      {plan.key === "enterprise" && !isCurrent && (
                        <p className="flex items-start gap-1.5 text-xs text-muted-foreground">
                          <Info className="mt-px size-3.5 shrink-0" aria-hidden="true" />
                          Skontaktuj się z nami, aby ustalić warunki.
                        </p>
                      )}
                    </div>
                  </li>
                );
              })}
            </ul>
          </section>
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
        {full ? "Limit wykorzystany — przejdź na wyższy plan, aby dodać więcej." : hint}
      </p>
    </div>
  );
}
