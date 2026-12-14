import Link from "next/link";
import { PageShell } from "@/components/page-shell";
import { notFound } from "next/navigation";
import { Handshake, Magnet, Plus, QrCode, Truck, UserCog } from "lucide-react";
import { EmptyList, StatTile } from "@/components/admin-section";
import { getOwnEvent } from "@/lib/events";
import { getEventPartners, getPartnerStats } from "@/lib/partners";
import { getPendingReviewCounts, getPortalAccessSummary } from "@/lib/partner-portal";
import { getActiveLeadCounts, getPendingQuestionCounts, isPartnerLeadsEnabled } from "@/lib/partner-leads";
import { getBoothRequestStatuses, loadBoothData } from "@/lib/booth-requests";
import { BOOTH_ERROR_HINT_ORGANIZER, BoothLoadError } from "@/components/booth-load-error";
import { Button } from "@/components/ui/button";
import { PartnerFormDialog } from "./partner-form-dialog";
import { PartnerCard } from "./partner-card";
import { PremiereNotice } from "../premiere-notice";

export default async function EventPartnersPage({
  params,
}: {
  params: Promise<{ eventId: string }>;
}) {
  const { eventId } = await params;
  const event = await getOwnEvent(eventId);

  if (!event) {
    notFound();
  }

  const leadsV2 = isPartnerLeadsEnabled();
  const empty = Promise.resolve({} as Record<string, number>);
  const [partners, partnerStats, pendingReviews, portalAccess, boothStatuses, pendingQuestions, activeLeads] = await Promise.all([
    getEventPartners(eventId),
    getPartnerStats(eventId),
    getPendingReviewCounts(eventId),
    getPortalAccessSummary(eventId),
    loadBoothData(() => getBoothRequestStatuses(eventId)),
    leadsV2 ? getPendingQuestionCounts(eventId) : empty,
    leadsV2 ? getActiveLeadCounts(eventId) : empty,
  ]);

  const leadFor = (id: string) =>
    leadsV2 ? (activeLeads[id] ?? 0) : (partnerStats[id]?.leads ?? 0);
  const pendingFor = (id: string) => (pendingReviews[id] ?? 0) + (pendingQuestions[id] ?? 0);
  const totalCheckins = partners.reduce((sum, p) => sum + (partnerStats[p.id]?.checkins ?? 0), 0);
  const totalLeads = partners.reduce((sum, p) => sum + leadFor(p.id), 0);
  const activePortals = partners.filter((p) => portalAccess[p.id] === "active").length;
  const totalPending = partners.reduce((sum, p) => sum + pendingFor(p.id), 0);

  return (
    <PageShell
      icon={Handshake}
      title="Partnerzy"
      description="Firmy i stoiska: profile, materiały, leady i logistyka."
      actions={
        <>
          <Button asChild variant="outline">
            <Link href={`/admin/events/${eventId}/partners/logistics`}>
              <Truck /> Logistyka stoisk
            </Link>
          </Button>
          <PartnerFormDialog
            eventId={eventId}
            trigger={
              <Button>
                <Plus aria-hidden="true" />
                Dodaj partnera
              </Button>
            }
          />
        </>
      }
    >
      <PremiereNotice eventId={eventId} event={event} kind="partners" />

      {!boothStatuses.ok && (
        <BoothLoadError title="Nie udało się wczytać wniosków o zapotrzebowanie na stoisko" hint={BOOTH_ERROR_HINT_ORGANIZER} />
      )}

      {partners.length === 0 ? (
        <EmptyList
          icon={Handshake}
          title="Nie masz jeszcze żadnych partnerów."
          text="Dodaj firmy wystawiające się na wydarzeniu. Każda dostanie kod QR stoiska i własny panel do materiałów i leadów."
        />
      ) : (
        <>
        <div className="grid grid-cols-2 gap-2 sm:gap-3 lg:grid-cols-4">
          <StatTile icon={Handshake} label="Partnerzy" value={partners.length} />
          <StatTile icon={QrCode} label="Wizyty" value={totalCheckins} />
          <StatTile icon={Magnet} label="Leady" value={totalLeads} />
          <StatTile
            icon={UserCog}
            label="Panele"
            value={`${activePortals} / ${partners.length}`}
            hint={totalPending > 0 ? `oczekuje: ${totalPending}` : "aktywne"}
          />
        </div>
        <ul className="grid gap-3 lg:grid-cols-2">
          {partners.map((partner) => (
            <li key={partner.id}>
            <PartnerCard
              eventId={eventId}
              partner={partner}
              checkinCount={partnerStats[partner.id]?.checkins ?? 0}
              // Faza B: leady = aktywne zgody z karty „Pytania od {partner}”. Zgody ze starego
              // checkboxa przy check-inie zostają jako archiwum (osobny eksport).
              leadCount={leadFor(partner.id)}
              legacyLeadCount={leadsV2 ? (partnerStats[partner.id]?.leads ?? 0) : 0}
              leadsV2={leadsV2}
              pendingReviews={pendingFor(partner.id)}
              portalAccess={portalAccess[partner.id] ?? "none"}
              boothStatus={boothStatuses.ok ? (boothStatuses.value[partner.id] ?? { kind: "none" }) : null}
            />
            </li>
          ))}
        </ul>
        </>
      )}
    </PageShell>
  );
}
