import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { getOwnEvent } from "@/lib/events";
import { featureGate } from "@/lib/entitlements";
import { getPartnerById, getPartnerStats } from "@/lib/partners";
import { Building2, ClipboardCheck, ExternalLink, FileText, Globe, MapPin, Pencil, QrCode, UserCog, Users } from "lucide-react";
import { StatTile } from "@/components/admin-section";
import { Button } from "@/components/ui/button";
import { PartnerFormDialog } from "../partner-form-dialog";
import {
  getPartnerAccessList,
  getPartnerContact,
  getPartnerMaterials,
  getProfileDraft,
  publishedProfile,
} from "@/lib/partner-portal";
import { accessStatus, changedProfileFields } from "@/lib/partner-portal-core";
import { partnerTierLabel } from "@/lib/partner-options";
import { getOrigin } from "@/lib/request-origin";
import { formatDateTime, getCurrentTimestamp } from "@/lib/format";
import { getBoothRequest, getCatalog, loadBoothData } from "@/lib/booth-requests";
import { BOOTH_ERROR_HINT_ORGANIZER, BOOTH_ERROR_TITLE, BoothLoadError } from "@/components/booth-load-error";
import { inPackagePendingIds, includedFor, isOverPackage, requestTimesLabel, vehicleLabel } from "@/lib/booth-requests-core";
import { FeatureLockedPage } from "@/components/upgrade-notice";
import { getLeadAudit, getPartnerLeadCount, getPartnerQuestions, isPartnerLeadsEnabled } from "@/lib/partner-leads";
import { AccessSection, ContactSection, DraftSection, MaterialsSection } from "./partner-portal-admin";
import { PageShell } from "@/components/page-shell";
import { TabbedSections } from "@/components/tabbed-sections";
import { partnerDetailTabs } from "@/lib/organizer-tabs";
import { resolveTabKey } from "@/lib/url-tabs";
import { PartnerLeadsAdmin } from "./partner-leads-admin";
import { BoothRequestAdmin, type AdminBoothRequestView } from "./booth-request-admin";
import { PartnerAttendeesAdmin } from "./partner-attendees-admin";
import { getPartnerAttendees } from "@/lib/partner-attendees";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export default async function PartnerPortalAdminPage({
  params,
  searchParams,
}: {
  params: Promise<{ eventId: string; partnerId: string }>;
  searchParams: Promise<{ tab?: string | string[] }>;
}) {
  const [{ eventId, partnerId }, { tab }] = await Promise.all([params, searchParams]);
  const event = await getOwnEvent(eventId);
  if (!event || !UUID.test(partnerId)) notFound();
  const gate = await featureGate(event.organization_id, "partner_portal");
  if (!gate.ok) return <FeatureLockedPage title="Panel partnera" message={gate.message} />;

  const partner = await getPartnerById(eventId, partnerId);
  if (!partner) notFound();

  const leadsEnabled = isPartnerLeadsEnabled();
  const [access, draft, materials, contact, boothData, questions, leadCount, audit, stats, partnerAttendees] = await Promise.all([
    getPartnerAccessList(partnerId),
    getProfileDraft(partnerId),
    getPartnerMaterials(partnerId),
    getPartnerContact(partnerId),
    // Błąd odczytu logistyki (np. brak migracji) → widoczny komunikat zamiast „Brak wniosku”.
    loadBoothData(() => Promise.all([getBoothRequest(partnerId), getCatalog(eventId)])),
    leadsEnabled ? getPartnerQuestions(partnerId) : Promise.resolve([]),
    leadsEnabled ? getPartnerLeadCount(partnerId) : Promise.resolve(0),
    leadsEnabled ? getLeadAudit(partnerId) : Promise.resolve([]),
    getPartnerStats(eventId),
    // Bilety partnera: bez migracji 20261231140000 → available = false, zakładki nie ma.
    getPartnerAttendees(partner, eventId),
  ]);
  const tz = event.timezone;
  const [boothRequest, catalog] = boothData.ok ? boothData.value : [null, []];
  const catalogById = new Map(catalog.map((c) => [c.id, c]));
  const boothView: AdminBoothRequestView | null = boothRequest && {
    items: boothRequest.items.map((i) => {
      const c = i.catalog_item_id ? catalogById.get(i.catalog_item_id) : undefined;
      const included = c ? includedFor(c, partner.tier) : null;
      return { ...i, included, over: isOverPackage(i.qty, included) };
    }),
    crewCount: boothRequest.crew_count,
    setup: requestTimesLabel(boothRequest.setup_start, boothRequest.setup_end, boothRequest.setup_note, tz),
    teardown: requestTimesLabel(boothRequest.teardown_start, boothRequest.teardown_end, boothRequest.teardown_note, tz),
    vehicle: boothRequest.vehicle,
    vehicleLabel: vehicleLabel(boothRequest),
    timesNeedFix: boothRequest.times_need_fix,
    submittedAt: formatDateTime(boothRequest.submitted_at, tz),
    // Tylko dopóki zmiana czeka na decyzję (rozpatrzone wnioski sprzed poprawki też bez etykiety).
    lateChange: !!boothRequest.late_change_at && boothRequest.items.some((i) => i.status === "pending"),
  };
  const origin = getOrigin(await headers());
  const now = getCurrentTimestamp();
  const published = publishedProfile(partner);
  const tier = partnerTierLabel(partner.tier);

  const { tabs, defaultTab } = partnerDetailTabs({
    draftPending: draft?.status === "pending",
    pendingMaterials: materials.filter((m) => m.status === "pending").length,
    pendingBoothItems: boothData.ok ? (boothRequest?.items.filter((i) => i.status === "pending").length ?? 0) : null,
    leads: leadsEnabled ? { pendingQuestions: questions.filter((q) => q.status === "pending").length } : null,
    partnerAttendees: partnerAttendees.available,
  });
  const accessView = access.map((a) => {
    const status = accessStatus(a, now);
    return {
      id: a.id,
      email: a.email,
      status,
      invited_at: a.invited_at,
      last_seen_at: a.last_seen_at,
      inviteUrl: status === "invited" ? `${origin}/partner/invite/${a.invite_token}` : null,
    };
  });

  const pendingMaterials = materials.filter((m) => m.status === "pending").length;
  const approvedMaterials = materials.filter((m) => m.status === "approved").length;
  const pendingBooth = boothData.ok ? (boothRequest?.items.filter((i) => i.status === "pending").length ?? 0) : 0;
  const pendingQuestions = questions.filter((q) => q.status === "pending").length;
  const pendingTotal = (draft?.status === "pending" ? 1 : 0) + pendingMaterials + pendingBooth + pendingQuestions;
  const activeAccess = accessView.filter((a) => a.status === "active").length;
  const invitedAccess = accessView.filter((a) => a.status === "invited").length;
  const checkins = stats[partnerId]?.checkins ?? 0;
  const website = partner.website_url?.replace(/^https?:\/\//, "").replace(/\/$/, "");

  return (
    <PageShell
      back={{ href: `/admin/events/${eventId}/partners`, label: "Wszyscy partnerzy" }}
      title={partner.name}
      badge={
        tier && (
          <span className="rounded-full bg-primary/10 px-2 py-0.5 text-xs font-medium text-primary">{tier}</span>
        )
      }
      description="Akceptujesz tu zmiany partnera w wizytówce, materiałach i stoisku oraz zarządzasz dostępem do jego panelu."
      actions={
        <>
          <Button asChild variant="outline">
            <a href={`/admin/events/${eventId}/partners/${partnerId}/booth-qr`} target="_blank" rel="noopener noreferrer">
              <QrCode aria-hidden="true" /> QR stoiska
            </a>
          </Button>
          <PartnerFormDialog
            eventId={eventId}
            partner={partner}
            trigger={
              <Button variant="outline">
                <Pencil aria-hidden="true" /> Edytuj dane
              </Button>
            }
          />
        </>
      }
    >
      <div className="flex items-center gap-3 rounded-2xl border bg-card p-3 shadow-xs sm:gap-4 sm:p-4">
        <div className="flex size-14 shrink-0 items-center justify-center overflow-hidden rounded-xl border bg-background p-1.5 sm:size-16">
          {partner.logo_url ? (
            // eslint-disable-next-line @next/next/no-img-element -- logo w Storage; next/image wymaga konfiguracji domen
            <img src={partner.logo_url} alt={`Logo ${partner.name}`} className="size-full object-contain" />
          ) : (
            <span className="flex size-full items-center justify-center rounded-lg bg-primary/10 text-primary">
              <Building2 className="size-6" aria-hidden="true" />
            </span>
          )}
        </div>
        <dl className="grid min-w-0 flex-1 gap-1.5 text-sm sm:grid-cols-2 sm:gap-x-4">
          <div className="flex min-w-0 items-center gap-1.5">
            <dt className="sr-only">Stoisko</dt>
            <MapPin className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
            <dd className={partner.booth_location ? "truncate" : "truncate text-muted-foreground"}>
              {partner.booth_location || "Stoisko bez lokalizacji"}
            </dd>
          </div>
          <div className="flex min-w-0 items-center gap-1.5">
            <dt className="sr-only">Strona www</dt>
            <Globe className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
            <dd className="min-w-0 truncate">
              {partner.website_url && website ? (
                <a href={partner.website_url} target="_blank" rel="noopener noreferrer" className="inline-flex max-w-full items-center gap-1 text-primary hover:underline">
                  <span className="truncate">{website}</span>
                  <ExternalLink className="size-3 shrink-0" aria-hidden="true" />
                </a>
              ) : (
                <span className="text-muted-foreground">Brak strony www</span>
              )}
            </dd>
          </div>
          <div className="flex min-w-0 items-center gap-1.5 sm:col-span-2">
            <dt className="sr-only">Osoba kontaktowa</dt>
            <UserCog className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
            <dd className={contact?.contact_name ? "truncate" : "truncate text-muted-foreground"}>
              {contact?.contact_name
                ? [contact.contact_name, contact.contact_email].filter(Boolean).join(" · ")
                : "Partner nie podał osoby kontaktowej"}
            </dd>
          </div>
        </dl>
      </div>

      <div className="grid grid-cols-2 gap-2 sm:gap-3 lg:grid-cols-4">
        <StatTile
          icon={ClipboardCheck}
          label="Do akceptacji"
          value={pendingTotal}
          hint={pendingTotal === 0 ? "wszystko rozpatrzone" : undefined}
        />
        <StatTile icon={QrCode} label="Wizyty" value={checkins} />
        <StatTile
          icon={FileText}
          label="Materiały"
          value={approvedMaterials}
          hint={materials.length > approvedMaterials ? `z ${materials.length} dodanych` : undefined}
        />
        <StatTile
          icon={Users}
          label="Dostęp"
          value={activeAccess}
          hint={invitedAccess > 0 ? `zaproszeni: ${invitedAccess}` : undefined}
        />
      </div>

      <TabbedSections
        idPrefix="partner-admin"
        ariaLabel="Sekcje partnera"
        tabs={tabs}
        defaultTab={defaultTab}
        initialTab={resolveTabKey(tab, tabs.map((t) => t.key), defaultTab)}
        panels={{
          wizytowka: (
            <DraftSection
              eventId={eventId}
              partnerId={partnerId}
              published={published}
              draft={draft}
              changed={draft ? changedProfileFields(published, draft) : []}
            />
          ),
          materialy: <MaterialsSection eventId={eventId} partnerId={partnerId} materials={materials} />,
          stoisko: boothData.ok ? (
            <BoothRequestAdmin
              eventId={eventId}
              partnerId={partnerId}
              request={boothView}
              inPackageCount={boothRequest ? inPackagePendingIds(boothRequest.items, catalog, partner.tier).length : 0}
            />
          ) : (
            <BoothLoadError title={BOOTH_ERROR_TITLE} hint={BOOTH_ERROR_HINT_ORGANIZER} />
          ),
          // Faza B — zakładka istnieje tylko przy włączonej funkcji (flaga + bramka prawna).
          leady: leadsEnabled ? (
            <PartnerLeadsAdmin
              eventId={eventId}
              partnerId={partnerId}
              questions={questions}
              leadCount={leadCount}
              audit={audit}
              timezone={event.timezone}
            />
          ) : null,
          bilety: partnerAttendees.available ? (
            <PartnerAttendeesAdmin
              eventId={eventId}
              partnerId={partnerId}
              quota={partnerAttendees.quota}
              attendees={partnerAttendees.attendees}
              timezone={event.timezone}
            />
          ) : null,
          kontakt: <ContactSection contact={contact} />,
          dostep: <AccessSection eventId={eventId} partnerId={partnerId} access={accessView} timezone={event.timezone} />,
        }}
      />
    </PageShell>
  );
}
