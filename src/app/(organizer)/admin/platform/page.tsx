import Link from "next/link";
import { Ban, Building2, ChevronRight, CreditCard, Package, SlidersHorizontal } from "lucide-react";
import { auditLog, requireSuperAdmin } from "@/lib/platform-admin";
import { isBillingEnabled } from "@/lib/entitlements";
import { listExternalSiteEvents, listOrganizations } from "@/lib/platform-data";
import { selectionCounts } from "@/lib/platform-selection";
import { pluralizePl } from "@/lib/format";
import { StatTile } from "@/components/admin-section";
import { Badge } from "@/components/ui/badge";
import { PlanBadge, SelectionBadge, formatDate } from "./plan-badge";
import { InitialsTile, PlatformHeading } from "./platform-heading";

export default async function PlatformOrganizationsPage() {
  const actor = await requireSuperAdmin();
  const [organizations, externalEvents] = await Promise.all([listOrganizations(), listExternalSiteEvents()]);
  // Najpierw niezatwierdzone — to te warto przejrzeć.
  const externalSorted = [...externalEvents].sort((a, b) => Number(a.trusted) - Number(b.trusted));
  await auditLog(actor, "view_organizations", { type: "platform" }, { count: organizations.length });

  const paid = organizations.filter((o) => o.effective.planKey && o.effective.planKey !== "free").length;
  const overrides = organizations.filter((o) => o.effective.source === "override").length;
  const suspended = organizations.filter((o) => o.suspension).length;
  const pastDue = organizations.filter((o) => o.subscription?.status === "past_due").length;
  const billingEnabled = isBillingEnabled();
  const chosen = selectionCounts(organizations.map((o) => o.selection));
  const chosenTotal = chosen.reduce((sum, c) => sum + c.count, 0);

  return (
    <>
      <PlatformHeading
        icon={Building2}
        title="Organizacje"
        description={
          billingEnabled
            ? "Efektywny plan: override → subskrypcja Stripe → Free. Wybory pakietów z okresu testów nie obowiązują."
            : "Billing wyłączony: obowiązuje pakiet wybrany przez organizatora (bezpłatnie), a bez wyboru pełny dostęp pilotażu. „Plan (billing)” to plan po włączeniu płatności."
        }
      />

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
        <StatTile icon={Building2} label="Organizacje" value={organizations.length} />
        <StatTile
          icon={CreditCard}
          label="Na płatnym planie"
          value={paid}
          hint={pastDue > 0 ? `${pastDue} z zaległą płatnością` : undefined}
        />
        <StatTile
          icon={Package}
          label="Wybrały pakiet"
          value={chosenTotal}
          hint={chosen.length > 0 ? chosen.map((c) => `${c.name} ${c.count}`).join(" · ") : undefined}
        />
        <StatTile icon={SlidersHorizontal} label="Z override" value={overrides} />
        <StatTile icon={Ban} label="Zawieszone" value={suspended} />
      </div>

      {organizations.length === 0 ? (
        <p className="rounded-2xl border border-dashed bg-card px-4 py-10 text-center text-sm text-muted-foreground">
          Brak organizacji.
        </p>
      ) : (
        <>
          {/* Telefon: karty zamiast szerokiej tabeli. */}
          <ul className="flex flex-col gap-2 md:hidden">
            {organizations.map((o) => (
              <li key={o.id}>
                <Link
                  href={`/admin/platform/organizations/${o.id}`}
                  className="flex items-center gap-3 rounded-2xl border bg-card p-3 shadow-xs transition-colors hover:bg-muted/40"
                >
                  <InitialsTile name={o.name} />
                  <div className="flex min-w-0 flex-1 flex-col gap-1">
                    <span className="flex min-w-0 items-center gap-2">
                      <span className="truncate font-medium">{o.name}</span>
                      {o.suspension && <Badge variant="destructive">zawieszona</Badge>}
                    </span>
                    <span className="truncate text-xs text-muted-foreground">
                      {o.owner_email ?? "—"} · {o.event_count}{" "}
                      {pluralizePl(o.event_count, ["event", "eventy", "eventów"])}
                    </span>
                    <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
                      <span className="text-xs text-muted-foreground">Wybrany:</span>
                      <SelectionBadge selection={o.selection} />
                    </span>
                    <PlanBadge plan={o.effective} />
                  </div>
                  <ChevronRight className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                </Link>
              </li>
            ))}
          </ul>

          <div className="hidden overflow-hidden rounded-2xl border bg-card shadow-xs md:block">
            <table className="w-full text-sm">
              <thead className="border-b bg-muted/40 text-left text-xs text-muted-foreground">
                <tr>
                  <th className="px-4 py-2.5 font-medium">Organizacja</th>
                  <th className="px-4 py-2.5 font-medium">Właściciel</th>
                  <th className="px-4 py-2.5 font-medium">Rejestracja</th>
                  <th className="px-4 py-2.5 text-right font-medium">Eventy</th>
                  <th className="px-4 py-2.5 font-medium">Wybrany pakiet</th>
                  <th className="px-4 py-2.5 font-medium">Plan (billing)</th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {organizations.map((o) => (
                  <tr key={o.id} className="transition-colors hover:bg-muted/30">
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-3">
                        <InitialsTile name={o.name} />
                        <div className="min-w-0">
                          <Link
                            href={`/admin/platform/organizations/${o.id}`}
                            className="font-medium underline-offset-4 hover:underline"
                          >
                            {o.name}
                          </Link>
                          {o.suspension && (
                            <Badge variant="destructive" className="ml-2">
                              zawieszona
                            </Badge>
                          )}
                          <p className="text-xs text-muted-foreground">{o.slug}</p>
                        </div>
                      </div>
                    </td>
                    <td className="px-4 py-3 text-muted-foreground">{o.owner_email ?? "—"}</td>
                    <td className="whitespace-nowrap px-4 py-3 text-muted-foreground">{formatDate(o.created_at)}</td>
                    <td className="px-4 py-3 text-right tabular-nums">{o.event_count}</td>
                    <td className="px-4 py-3">
                      <SelectionBadge selection={o.selection} showDate />
                    </td>
                    <td className="px-4 py-3">
                      <PlanBadge plan={o.effective} />
                      {o.subscription?.status === "past_due" && (
                        <p className="mt-1 text-xs text-destructive">zaległa płatność</p>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}

      {externalSorted.length > 0 && (
        <section className="flex flex-col gap-3">
          <h2 className="text-lg font-semibold">
            Strony wydarzeń u organizatorów{" "}
            <span className="font-normal text-muted-foreground">({externalSorted.length})</span>
          </h2>
          <p className="text-sm text-muted-foreground">
            Dokąd prowadzą adresy wydarzeń w Eventro. Niezatwierdzeni organizatorzy pokazują gościom
            stronę pośrednią; zatwierdzenie jest na stronie organizacji.
          </p>
          <ul className="flex flex-col divide-y rounded-2xl border bg-card">
            {externalSorted.map((e) => (
              <li key={e.id} className="flex flex-col gap-0.5 px-4 py-3 text-sm">
                <div className="flex flex-wrap items-center gap-2">
                  <Link href={`/admin/platform/organizations/${e.organization_id}`} className="font-medium hover:underline">
                    {e.organization_name ?? "—"}
                  </Link>
                  <span className="text-muted-foreground">· {e.name}</span>
                  <Badge variant={e.trusted ? "secondary" : "outline"}>{e.trusted ? "zatwierdzony" : "strona pośrednia"}</Badge>
                </div>
                <span className="break-all text-xs text-muted-foreground">
                  /e/{e.slug} → <span className="font-mono">{e.external_site_url}</span>
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}
    </>
  );
}
