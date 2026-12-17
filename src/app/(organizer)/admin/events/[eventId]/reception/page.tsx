import { ScanLine } from "lucide-react";
import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { getOwnEvent } from "@/lib/events";
import { getCurrentMembership } from "@/lib/organizations";
import { hasFeature } from "@/lib/entitlements";
import { getReceptionList } from "@/lib/reception";
import { getOrigin } from "@/lib/request-origin";
import { ReceptionPanel } from "@/components/reception-panel";
import { PageShell } from "@/components/page-shell";
import { PageTour, TourButton } from "../event-tour";
import { ReceptionTokenSection } from "./reception-token-section";
import {
  organizerBadgeLabel,
  organizerCheckInByQr,
  organizerCheckInById,
  organizerReceptionPresence,
  organizerUndoCheckIn,
} from "./actions";

export default async function ReceptionPage({
  params,
}: {
  params: Promise<{ eventId: string }>;
}) {
  const { eventId } = await params;

  // Strona dostępna także dla roli recepcji (zespół organizacji).
  const [event, origin, membership] = await Promise.all([
    getOwnEvent(eventId, "reception"),
    headers().then(getOrigin),
    getCurrentMembership(),
  ]);

  if (!event) notFound();
  const [attendees, badgesEnabled] = await Promise.all([
    getReceptionList(eventId),
    hasFeature(event.organization_id, "badges"),
  ]);
  const receptionOnly = membership?.role === "reception";

  const checkInByQr = organizerCheckInByQr.bind(null, eventId);
  const checkInById = organizerCheckInById.bind(null, eventId);
  const undoCheckIn = organizerUndoCheckIn.bind(null, eventId);
  const badgeLabel = organizerBadgeLabel.bind(null, eventId);
  const presence = organizerReceptionPresence.bind(null, eventId);

  // Wspólna rama panelu organizatora (tytuł, szerokość). Bez zakładek: recepcja to jedno narzędzie
  // (licznik, skan QR, szukajka, filtry, lista) — kolejne kliknięcia tylko by spowalniały check-in.
  // Panel ma własne marginesy (wspólny z publiczną stroną recepcji), więc znosimy marginesy ramy.
  return (
    <PageShell
      icon={ScanLine}
      title="Recepcja"
      description="Wpuszczanie na wydarzenie: skan kodu QR z biletu albo wyszukanie po nazwisku."
      actions={receptionOnly ? undefined : <TourButton tour="recepcja" label="Jak to działa?" />}
    >
      {!receptionOnly && <PageTour id="recepcja" />}
      <div className="-mx-4">
        <ReceptionPanel
          attendees={attendees}
          checkInByQrAction={checkInByQr}
          checkInByIdAction={checkInById}
          undoCheckInAction={undoCheckIn}
          presenceAction={presence}
          badgeLabelAction={badgesEnabled ? badgeLabel : undefined}
          stickyTopClass="top-14"
          stickyBgClass="bg-[color-mix(in_oklab,var(--muted)_30%,var(--background))]"
          receptionLinkSlot={
            receptionOnly ? undefined : <ReceptionTokenSection
              compact
              eventId={eventId}
              receptionToken={event.reception_token}
              eventSlug={event.slug}
              origin={origin}
            />
          }
        />
      </div>
    </PageShell>
  );
}
