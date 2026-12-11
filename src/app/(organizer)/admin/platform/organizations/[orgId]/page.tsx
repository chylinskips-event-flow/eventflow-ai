import { notFound } from "next/navigation";
import { CalendarDays, Check, CreditCard, ExternalLink, Mail, Package, ShieldAlert, SlidersHorizontal, X } from "lucide-react";
import { planTheme } from "@/components/pricing/plan-theme";
import { formatPct } from "@/components/pricing/plan-card";
import { isBillingEnabled } from "@/lib/entitlements";
import {
  FEATURE_KEYS,
  FEATURE_LABELS,
  computeSelectionEntitlements,
  type PlanRow,
} from "@/lib/entitlements-core";
import { currentAccess, type PlatformSelection } from "@/lib/platform-selection";
import { cn } from "@/lib/utils";
import { pluralizePl } from "@/lib/format";
import { auditLog, requireSuperAdmin } from "@/lib/platform-admin";
import { getOrganization, getPlans, getRedirectTrust, listEvents, listExternalSiteEvents } from "@/lib/platform-data";
import Link from "next/link";
import { ChevronLeft } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { PlatformActionForm } from "../../action-form";
import {
  clearPlanSelection,
  removePlanOverride,
  setPlanSelection,
  setPlanOverride,
  suspendOrganization,
  trustOrganizationRedirect,
  unsuspendOrganization,
  untrustOrganizationRedirect,
} from "../../actions";
import { PlatformEventTable } from "../../event-table";
import { PlanBadge, formatDate, formatDateTime } from "../../plan-badge";
import { InitialsTile } from "../../platform-heading";
import { PlatformCard } from "../../platform-card";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const SUB_STATUS: Record<string, string> = {
  trialing: "okres próbny",
  active: "aktywna",
  past_due: "zaległa płatność",
  canceled: "anulowana",
  incomplete: "niedokończona",
  unpaid: "nieopłacona",
};

export default async function PlatformOrganizationPage({
  params,
}: {
  params: Promise<{ orgId: string }>;
}) {
  const actor = await requireSuperAdmin();
  const { orgId } = await params;
  if (!UUID.test(orgId)) notFound();

  const [org, plans, events, redirectTrust, externalEvents] = await Promise.all([
    getOrganization(orgId),
    getPlans(),
    listEvents(orgId),
    getRedirectTrust(orgId),
    listExternalSiteEvents(orgId),
  ]);
  if (!org) notFound();
  await auditLog(actor, "view_organization", { type: "organization", id: org.id });

  const override = org.override;
  const billingEnabled = isBillingEnabled();
  const commission = override?.limits?.ticket_commission_pct;

  return (
    <>
      <div className="flex flex-col gap-3">
        <Link
          href="/admin/platform"
          className="inline-flex w-fit items-center gap-1 rounded-md text-sm text-muted-foreground transition-colors hover:text-foreground"
        >
          <ChevronLeft className="size-4" aria-hidden="true" />
          Organizacje
        </Link>
        <div className="flex items-start gap-3">
          <InitialsTile name={org.name} className="size-12 text-base" />
          <div className="flex min-w-0 flex-col gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-2xl font-bold tracking-tight">{org.name}</h1>
              {org.suspension && <Badge variant="destructive">Konto zawieszone</Badge>}
            </div>
            <ul className="flex flex-wrap gap-x-4 gap-y-1 text-sm text-muted-foreground">
              <li className="flex items-center gap-1.5">
                <Mail className="size-4 shrink-0" aria-hidden="true" />
                <span className="break-all">{org.owner_email ?? "—"}</span>
              </li>
              <li className="flex items-center gap-1.5">
                <CalendarDays className="size-4 shrink-0" aria-hidden="true" />
                zarejestrowana {formatDate(org.created_at)}
              </li>
              <li>
                {org.event_count} {pluralizePl(org.event_count, ["event", "eventy", "eventów"])}
              </li>
              {org.billing_email && org.billing_email !== org.owner_email && (
                <li>faktury: {org.billing_email}</li>
              )}
            </ul>
          </div>
        </div>
      </div>

      <SelectionCard
        organizationId={org.id}
        selection={org.selection}
        plans={plans}
        billingEnabled={billingEnabled}
        effective={org.effective}
      />

      <div className="grid items-start gap-6 lg:grid-cols-2">
        <PlatformCard
          icon={CreditCard}
          title={billingEnabled ? "Efektywny plan" : "Plan po włączeniu billingu"}
          description="Override → subskrypcja Stripe → Free."
        >
          <div className="flex flex-col gap-4 text-sm">
            <PlanBadge plan={org.effective} />
            <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 rounded-xl bg-muted/50 p-3">
              <dt className="text-muted-foreground">Subskrypcja Stripe</dt>
              <dd>
                {org.subscription
                  ? `${org.subscription.plan_key} · ${SUB_STATUS[org.subscription.status] ?? org.subscription.status}` +
                    (org.subscription.current_period_end &&
                    ["trialing", "active", "past_due"].includes(org.subscription.status)
                      ? `, do ${formatDate(org.subscription.current_period_end)}`
                      : "")
                  : "brak"}
              </dd>
              <dt className="text-muted-foreground">Override</dt>
              <dd>
                {override
                  ? `${override.plan_key ?? "bez zmiany planu"}` +
                    (override.expires_at ? `, do ${formatDate(override.expires_at)}` : ", bezterminowo") +
                    (commission != null ? `, prowizja ${commission}%` : "")
                  : "brak"}
              </dd>
              {override?.reason && (
                <>
                  <dt className="text-muted-foreground">Powód</dt>
                  <dd>{override.reason}</dd>
                </>
              )}
            </dl>
          </div>
        </PlatformCard>

        <PlatformCard
          icon={SlidersHorizontal}
          title={override ? "Zmień override" : "Nadaj override"}
          description="Grandfathering / comp / trial. Obowiązuje wyższy z planów: ręczny albo z subskrypcji Stripe (ręczny nie obniża opłaconego); webhook go nie nadpisuje."
        >
            <PlatformActionForm
              // Remount po zmianie override'u — pola pokazują aktualny stan, nie poprzedni wybór.
              key={override?.updated_at ?? "no-override"}
              action={setPlanOverride.bind(null, org.id)}
              submitLabel={override ? "Zapisz override" : "Nadaj override"}
            >
              <div className="flex flex-col gap-2">
                <Label htmlFor="plan_key">Plan</Label>
                <select
                  id="plan_key"
                  name="plan_key"
                  defaultValue={override?.plan_key ?? ""}
                  className="h-9 rounded-md border bg-background px-3 text-sm shadow-xs focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                >
                  <option value="">— bez zmiany planu (tylko prowizja) —</option>
                  {plans.map((p) => (
                    <option key={p.key} value={p.key}>
                      {p.name}
                      {p.is_active ? "" : " (nieaktywny)"}
                    </option>
                  ))}
                </select>
              </div>
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="flex flex-col gap-2">
                  <Label htmlFor="expires_at">Ważny do (opcjonalnie)</Label>
                  <Input
                    id="expires_at"
                    name="expires_at"
                    type="date"
                    defaultValue={override?.expires_at?.slice(0, 10) ?? ""}
                  />
                </div>
                <div className="flex flex-col gap-2">
                  <Label htmlFor="ticket_commission_pct">Prowizja od biletów % (opcjonalnie)</Label>
                  <Input
                    id="ticket_commission_pct"
                    name="ticket_commission_pct"
                    inputMode="decimal"
                    placeholder="z planu"
                    defaultValue={commission ?? ""}
                  />
                </div>
              </div>
              <div className="flex flex-col gap-2">
                <Label htmlFor="reason">Powód / notatka</Label>
                <Input
                  id="reason"
                  name="reason"
                  required
                  maxLength={500}
                  placeholder="np. pilot, grandfathering"
                  defaultValue={override?.reason ?? ""}
                />
              </div>
            </PlatformActionForm>

            {override && (
              <div className="border-t pt-4">
                <PlatformActionForm
                  action={removePlanOverride.bind(null, org.id)}
                  submitLabel="Zdejmij override"
                  variant="outline"
                  confirm="Zdjąć override? Organizacja wróci pod subskrypcję Stripe / Free."
                />
              </div>
            )}
        </PlatformCard>
      </div>

      <PlatformCard
        icon={ShieldAlert}
        tone="danger"
        title="Zawieszenie konta"
        description="Zawieszony organizator nie może korzystać z panelu, a jego eventy znikają z publicznego dostępu. Dane zostają."
      >
          {org.suspension ? (
            <div className="flex flex-col gap-3 text-sm">
              <p>
                Zawieszone {formatDate(org.suspension.created_at)}
                {org.suspension.reason ? `. Powód: ${org.suspension.reason}` : ""}
              </p>
              <PlatformActionForm
                action={unsuspendOrganization.bind(null, org.id)}
                submitLabel="Odwieś konto"
                variant="outline"
              />
            </div>
          ) : (
            <PlatformActionForm
              action={suspendOrganization.bind(null, org.id)}
              submitLabel="Zawieś konto"
              variant="destructive"
              confirm={`Zawiesić konto „${org.name}”? Organizator straci dostęp, a eventy znikną publicznie.`}
            >
              <Input name="reason" placeholder="Powód zawieszenia" required maxLength={500} />
            </PlatformActionForm>
          )}
      </PlatformCard>

      <PlatformCard
        icon={ExternalLink}
        title="Przekierowanie na stronę organizatora"
        description="Zatwierdzony organizator: goście jego wydarzeń trafiają od razu na jego stronę. Bez zatwierdzenia widzą stronę pośrednią z adresem docelowym i przyciskiem „Przejdź”."
      >
        <div className="flex flex-col gap-3 text-sm">
          {externalEvents.length === 0 ? (
            <p className="text-muted-foreground">Żadne wydarzenie nie kieruje gości na stronę organizatora.</p>
          ) : (
            <ul className="flex flex-col gap-1.5">
              {externalEvents.map((e) => (
                <li key={e.id} className="flex flex-col gap-0.5">
                  <span className="font-medium">{e.name}</span>
                  <span className="break-all text-xs text-muted-foreground">
                    /e/{e.slug} → <span className="font-mono">{e.external_site_url}</span>
                  </span>
                </li>
              ))}
            </ul>
          )}
          {redirectTrust ? (
            <>
              <p>Zatwierdzony {formatDate(redirectTrust.created_at)}.</p>
              <PlatformActionForm
                action={untrustOrganizationRedirect.bind(null, org.id)}
                submitLabel="Cofnij zatwierdzenie"
                variant="outline"
              />
            </>
          ) : (
            <PlatformActionForm
              action={trustOrganizationRedirect.bind(null, org.id)}
              submitLabel="Zatwierdź bezpośrednie przekierowanie"
              confirm={`Zatwierdzić „${org.name}”? Goście jego wydarzeń będą od razu przekierowywani na adresy podane przez organizatora.`}
            />
          )}
        </div>
      </PlatformCard>

      <section className="flex flex-col gap-3">
        <h2 className="text-lg font-semibold">
          Eventy <span className="font-normal text-muted-foreground">({events.length})</span>
        </h2>
        <PlatformEventTable events={events} showOrganization={false} />
      </section>
    </>
  );
}

/** Pakiet wybrany przez organizatora na czas testów: co obowiązuje, kiedy i kto wybrał, limity, funkcje. */
function SelectionCard({
  organizationId,
  selection,
  plans,
  billingEnabled,
  effective,
}: {
  organizationId: string;
  selection: PlatformSelection | null;
  plans: PlanRow[];
  billingEnabled: boolean;
  effective: { planKey: string | null; planName: string | null };
}) {
  const access = currentAccess(billingEnabled, selection, effective);
  const description = billingEnabled
    ? "Billing włączony: wybór z okresu testów nie obowiązuje, liczy się plan efektywny poniżej."
    : "Billing wyłączony: organizator korzysta bezpłatnie z funkcji i limitów wybranego pakietu, bez prowizji od biletów.";

  const changeForm = billingEnabled ? null : (
    <SelectionForm organizationId={organizationId} selection={selection} plans={plans} />
  );

  if (!selection) {
    return (
      <PlatformCard icon={Package} title="Wybrany pakiet" description={description}>
        <p className="rounded-xl bg-muted/50 p-3 text-sm">
          Organizator nie wybrał pakietu.{" "}
          {access.kind === "pilot" ? (
            <>
              Obowiązuje <strong className="font-medium">pełny dostęp pilotażu</strong>: wszystkie funkcje, bez limitów.
            </>
          ) : (
            <>
              Obowiązuje plan <strong className="font-medium">{access.label}</strong>.
            </>
          )}
        </p>
        {changeForm}
      </PlatformCard>
    );
  }

  const theme = planTheme(selection.plan_key);
  const Icon = theme.icon;
  const entitlements = selection.plan_active ? computeSelectionEntitlements(plans, selection.plan_key) : null;
  const enabled = entitlements ? FEATURE_KEYS.filter((k) => entitlements.features[k]) : [];
  const disabled = entitlements ? FEATURE_KEYS.filter((k) => !entitlements.features[k]) : [];
  const status =
    access.kind === "selection"
      ? { label: "Obowiązuje teraz", variant: "success" as const }
      : access.kind === "billing"
        ? { label: "Nie obowiązuje (billing włączony)", variant: "secondary" as const }
        : { label: "Pakiet nieaktywny, pełny dostęp pilotażu", variant: "warning" as const };

  const limit = (value: number | null | undefined) => (value == null ? "bez limitu" : `do ${value}`);

  return (
    <PlatformCard icon={Package} title="Wybrany pakiet" description={description}>
      <div className="flex flex-col gap-5 text-sm">
        <div className="flex flex-wrap items-center gap-3">
          <span className={cn("flex size-10 shrink-0 items-center justify-center rounded-xl", theme.tile)}>
            <Icon className="size-5" aria-hidden="true" />
          </span>
          <span className="text-lg font-semibold">{selection.plan_name ?? selection.plan_key}</span>
          <Badge variant={status.variant}>{status.label}</Badge>
        </div>

        <div className="grid gap-4 lg:grid-cols-2">
          <dl className="grid grid-cols-[auto_1fr] content-start gap-x-4 gap-y-2 rounded-xl bg-muted/50 p-3">
            <dt className="text-muted-foreground">Wybrany</dt>
            <dd>{formatDateTime(selection.created_at)}</dd>
            {selection.updated_at !== selection.created_at && (
              <>
                <dt className="text-muted-foreground">Ostatnia zmiana</dt>
                <dd>{formatDateTime(selection.updated_at)}</dd>
              </>
            )}
            <dt className="text-muted-foreground">Wybrał(a)</dt>
            <dd className="break-all">{selection.selected_by_email ?? "—"}</dd>
          </dl>

          {entitlements && (
            <dl className="grid grid-cols-[auto_1fr] content-start gap-x-4 gap-y-2 rounded-xl bg-muted/50 p-3">
              <dt className="text-muted-foreground">Uczestnicy na wydarzenie</dt>
              <dd className="tabular-nums">{limit(entitlements.limits.max_attendees_per_event)}</dd>
              <dt className="text-muted-foreground">Aktywne wydarzenia</dt>
              <dd className="tabular-nums">{limit(entitlements.limits.max_events)}</dd>
              <dt className="text-muted-foreground">Prowizja od biletów</dt>
              <dd className="tabular-nums">
                {formatPct(entitlements.limits.ticket_commission_pct ?? 0)}
                {!billingEnabled && <span className="text-muted-foreground"> (okres testów)</span>}
              </dd>
            </dl>
          )}
        </div>

        {entitlements && (
          <div className="flex flex-col gap-3">
            <h3 className="font-medium">
              Funkcje{" "}
              <span className="font-normal text-muted-foreground">
                (włączone {enabled.length} z {FEATURE_KEYS.length})
              </span>
            </h3>
            <ul className="grid gap-x-6 gap-y-1.5 sm:grid-cols-2 lg:grid-cols-3">
              {[...enabled, ...disabled].map((key) => {
                const on = entitlements.features[key];
                return (
                  <li key={key} className={cn("flex items-start gap-2", !on && "text-muted-foreground")}>
                    {on ? (
                      <Check className={cn("mt-0.5 size-4 shrink-0", theme.check)} aria-hidden="true" />
                    ) : (
                      <X className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
                    )}
                    <span>
                      <span className="sr-only">{on ? "Włączone: " : "Wyłączone: "}</span>
                      {FEATURE_LABELS[key]}
                    </span>
                  </li>
                );
              })}
            </ul>
          </div>
        )}

        {changeForm}
      </div>
    </PlatformCard>
  );
}

/** Zmiana / usunięcie pakietu przez operatora (tylko przy wyłączonym billingu). */
function SelectionForm({
  organizationId,
  selection,
  plans,
}: {
  organizationId: string;
  selection: PlatformSelection | null;
  plans: PlanRow[];
}) {
  const active = plans.filter((p) => p.is_active);
  const current = selection && selection.plan_active ? selection.plan_key : "";
  return (
    <div className="flex flex-col gap-4 border-t pt-4">
      <PlatformActionForm
        // Remount po zmianie — pole pokazuje aktualny pakiet, nie poprzedni wybór.
        key={selection?.updated_at ?? "no-selection"}
        action={setPlanSelection.bind(null, organizationId)}
        submitLabel={selection ? "Zmień pakiet" : "Ustaw pakiet"}
        confirm="Zmienić pakiet organizacji? Funkcje i limity zmienią się od razu, organizator zobaczy nowy pakiet w swoim panelu."
      >
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="flex flex-col gap-2">
            <Label htmlFor="selection_plan_key">{selection ? "Nowy pakiet" : "Pakiet"}</Label>
            <select
              id="selection_plan_key"
              name="plan_key"
              required
              defaultValue={current}
              className="h-9 rounded-md border bg-background px-3 text-sm shadow-xs focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
            >
              <option value="" disabled>
                — wybierz pakiet —
              </option>
              {active.map((p) => (
                <option key={p.key} value={p.key}>
                  {p.name}
                </option>
              ))}
            </select>
          </div>
          <div className="flex flex-col gap-2">
            <Label htmlFor="selection_note">Notatka do audytu (opcjonalnie)</Label>
            <Input id="selection_note" name="note" maxLength={500} placeholder="np. prośba organizatora mailem" />
          </div>
        </div>
      </PlatformActionForm>

      {selection && (
        <PlatformActionForm
          action={clearPlanSelection.bind(null, organizationId)}
          submitLabel="Usuń wybór (pełny dostęp)"
          variant="outline"
          confirm="Usunąć wybrany pakiet? Organizacja wróci do pełnego dostępu pilotażu (wszystkie funkcje, bez limitów)."
        />
      )}
    </div>
  );
}
