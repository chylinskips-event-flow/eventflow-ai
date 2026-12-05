import { ScanLine } from "lucide-react";
import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { getOwnEvent } from "@/lib/events";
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
  organizerUndoCheckIn,
} from "./actions";

export default async function ReceptionPage({
  params,
}: {
  params: Promise<{ eventId: string }>;
}) {
  const { eventId } = await params;

  const [event, attendees, origin] = await Promise.all([
    getOwnEvent(eventId),
    getReceptionList(eventId),
    headers().then(getOrigin),
  ]);

  if (!event) notFound();

  const checkInByQr = organizerCheckInByQr.bind(null, eventId);
  const checkInById = organizerCheckInById.bind(null, eventId);
  const undoCheckIn = organizerUndoCheckIn.bind(null, eventId);
  const badgeLabel = organizerBadgeLabel.bind(null, eventId);
  const badgesEnabled = await hasFeature(event.organization_id, "badges");

  // Wspólna rama panelu organizatora (tytuł, szerokość). Bez zakładek: recepcja to jedno narzędzie
  // (licznik, skan QR, szukajka, filtry, lista) — kolejne kliknięcia tylko by spowalniały check-in.
  // Panel ma własne marginesy (wspólny z publiczną stroną recepcji), więc znosimy marginesy ramy.
  return (
    <PageShell
      icon={ScanLine}
      title="Recepcja"
      description="Wpuszczanie na wydarzenie: skan kodu QR z biletu albo wyszukanie po nazwisku."
      actions={<TourButton tour="recepcja" label="Jak to działa?" />}
    >
      <PageTour id="recepcja" />
      <div className="-mx-4">
        <ReceptionPanel
          attendees={attendees}
          checkInByQrAction={checkInByQr}
          checkInByIdAction={checkInById}
          undoCheckInAction={undoCheckIn}
          badgeLabelAction={badgesEnabled ? badgeLabel : undefined}
          stickyTopClass="top-14"
          stickyBgClass="bg-[color-mix(in_oklab,var(--muted)_30%,var(--background))]"
          receptionLinkSlot={
            <ReceptionTokenSection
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
