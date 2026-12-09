import { EmbedPanel } from "./embed-panel";
import { OwnSiteCard } from "./own-site-card";
import { notFound } from "next/navigation";
import { getOwnEvent } from "@/lib/events";
import { getPaidOrderCount } from "@/lib/orders";
import { createAdminClient } from "@/lib/supabase/admin";
import { getDomainStatus, vercelDomainsConfigured } from "@/lib/vercel-domains";
import { EventEditForm } from "../form";
import { ChecklistRestoreButton } from "../event-checklist";
import { computeChecklist, missingBeforePublish } from "@/lib/event-checklist";
import { getPlanExtras } from "@/lib/event-plan-data";
import { buildEventApexUrl } from "@/lib/event-url";
import { getOrigin } from "@/lib/request-origin";
import { headers } from "next/headers";
import { SubdomainStatus } from "../subdomain-status";
import { featureGate } from "@/lib/entitlements";
import { checkCustomDomain, getEventCustomDomain } from "@/lib/custom-domain";
import { CustomDomainPanel } from "./custom-domain-panel";
import { PageStylePanel } from "./page-style-panel";
import { SETTINGS_DEFAULT_TAB, SETTINGS_TAB_KEYS } from "@/lib/organizer-tabs";
import { resolveTabKey } from "@/lib/url-tabs";

/** Ustawienia wydarzenia (Ogólne · Branding · Identyfikatory · Strefa niebezpieczna). Przegląd liczb jest na Pulpicie. */
export default async function EventSettingsPage({
  params,
  searchParams,
}: {
  params: Promise<{ eventId: string }>;
  searchParams: Promise<{ tab?: string | string[] }>;
}) {
  const [{ eventId }, { tab }] = await Promise.all([params, searchParams]);
  const event = await getOwnEvent(eventId);

  if (!event) {
    notFound();
  }

  const isPublished = event.status === "published" || event.status === "live";
  const [subdomainsGate, badgesGate, domainGate, domainRow] = await Promise.all([
    featureGate(event.organization_id, "subdomains"),
    featureGate(event.organization_id, "badges"),
    featureGate(event.organization_id, "custom_domain"),
    getEventCustomDomain(eventId),
  ]);
  const domainView = domainRow && domainGate.ok ? await checkCustomDomain(domainRow) : null;
  const rootDomain = process.env.ROOT_DOMAIN ?? "eventro.pl";
  let subdomainInitialState: "active" | "activating" | "error" | "unknown" = "unknown";

  if (isPublished && subdomainsGate.ok && vercelDomainsConfigured()) {
    const domainStatus = await getDomainStatus(`${event.slug}.${rootDomain}`);
    if (domainStatus === "missing") {
      // Domeny nie ma w projekcie Vercel — subdomena celowo nieaktywna (neutralna linia, bez „Ponów”).
      subdomainInitialState = "unknown";
    } else if (domainStatus === null) {
      subdomainInitialState = "error";
    } else if (domainStatus.verified) {
      subdomainInitialState = "active";
    } else {
      subdomainInitialState = "activating";
    }
  }

  const admin = createAdminClient();

  // Liczniki do ostrzeżenia przed publikacją — lekkie zapytania count (head), równolegle.
  const countFor = (table: "ticket_types" | "sessions" | "speakers" | "partners") =>
    admin.from(table).select("id", { count: "exact", head: true }).eq("event_id", eventId);
  const [{ count: attendeeCount }, paidOrderCount, ticketTypes, sessions, speakers, partners, origin, extras] = await Promise.all([
    admin.from("attendees").select("id", { count: "exact", head: true }).eq("event_id", eventId),
    getPaidOrderCount(eventId),
    countFor("ticket_types"),
    countFor("sessions"),
    countFor("speakers"),
    countFor("partners"),
    headers().then(getOrigin),
    getPlanExtras(eventId, event.setup_profile),
  ]);
  const checklist = computeChecklist({
    eventId,
    status: event.status,
    startsAt: event.starts_at,
    endsAt: event.ends_at,
    location: event.location,
    logoUrl: event.logo_url,
    primaryColor: event.primary_color,
    registrationOpen: event.registration_open,
    ticketTypes: ticketTypes.count ?? 0,
    sessions: sessions.count ?? 0,
    speakers: speakers.count ?? 0,
    partners: partners.count ?? 0,
    publicUrl: buildEventApexUrl(event.slug, origin),
    externalSiteUrl: event.external_site_url ?? null,
    requiresApproval: event.requires_approval,
    ...extras,
  });

  return (
    <EventEditForm
      event={event}
      initialTab={resolveTabKey(tab, SETTINGS_TAB_KEYS, SETTINGS_DEFAULT_TAB)}
      attendeeCount={attendeeCount ?? 0}
      paidOrderCount={paidOrderCount ?? 0}
      badgesLockedMessage={badgesGate.ok ? null : badgesGate.message}
      publishMissing={missingBeforePublish(checklist)}
      generalExtra={<ChecklistRestoreButton eventId={eventId} />}
      brandingExtra={<PageStylePanel eventId={eventId} eventName={event.name} initial={event.page_style} />}
      embedPanel={
        <div className="flex flex-col gap-6">
        <OwnSiteCard eventId={eventId} initialUrl={event.external_site_url ?? null} />
        <EmbedPanel
          slug={event.slug}
          appOrigin={process.env.NEXT_PUBLIC_ROOT_DOMAIN ? `https://${process.env.NEXT_PUBLIC_ROOT_DOMAIN}` : origin}
          published={event.status === "published" || event.status === "live"}
          registrationOpen={Boolean(event.registration_open)}
        />
        </div>
      }
      domainPanel={
        <CustomDomainPanel
          eventId={eventId}
          apexUrl={buildEventApexUrl(event.slug, origin)}
          initialView={domainView}
          lockedMessage={domainGate.ok ? null : domainGate.message}
          unavailableMessage={
            vercelDomainsConfigured() ? null : "Podpinanie własnej domeny działa na produkcji (eventro.pl), nie w wersji testowej."
          }
        />
      }
      subdomainStatus={
        isPublished && !subdomainsGate.ok ? (
          <p className="text-sm text-muted-foreground">{subdomainsGate.message}</p>
        ) : isPublished ? (
          <SubdomainStatus eventId={eventId} slug={event.slug} initialState={subdomainInitialState} />
        ) : null
      }
    />
  );
}
