import { notFound } from "next/navigation";
import { CalendarDays, CreditCard, Mail, ShieldAlert, SlidersHorizontal } from "lucide-react";
import { pluralizePl } from "@/lib/format";
import { auditLog, requireSuperAdmin } from "@/lib/platform-admin";
import { getOrganization, getPlans, listEvents } from "@/lib/platform-data";
import Link from "next/link";
import { ChevronLeft } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { PlatformActionForm } from "../../action-form";
import {
  removePlanOverride,
  setPlanOverride,
  suspendOrganization,
  unsuspendOrganization,
} from "../../actions";
import { PlatformEventTable } from "../../event-table";
import { PlanBadge, formatDate } from "../../plan-badge";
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

  const [org, plans, events] = await Promise.all([
    getOrganization(orgId),
    getPlans(),
    listEvents(orgId),
  ]);
  if (!org) notFound();
  await auditLog(actor, "view_organization", { type: "organization", id: org.id });

  const override = org.override;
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

      <div className="grid items-start gap-6 lg:grid-cols-2">
        <PlatformCard icon={CreditCard} title="Efektywny plan" description="Override → subskrypcja Stripe → Free.">
          <div className="flex flex-col gap-4 text-sm">
            <PlanBadge plan={org.effective} />
            <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 rounded-xl bg-muted/50 p-3">
              <dt className="text-muted-foreground">Subskrypcja Stripe</dt>
              <dd>
                {org.subscription
                  ? `${org.subscription.plan_key} — ${SUB_STATUS[org.subscription.status] ?? org.subscription.status}` +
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
                  placeholder="np. pilot — grandfathering"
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
                {org.suspension.reason ? ` — ${org.suspension.reason}` : ""}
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

      <section className="flex flex-col gap-3">
        <h2 className="text-lg font-semibold">
          Eventy <span className="font-normal text-muted-foreground">({events.length})</span>
        </h2>
        <PlatformEventTable events={events} showOrganization={false} />
      </section>
    </>
  );
}
