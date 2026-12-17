import { ClipboardCheck } from "lucide-react";
import { headers } from "next/headers";
import { getOrigin } from "@/lib/request-origin";
import { buildEventBasePath } from "@/lib/event-url";
import { eventStaffPresenceUrl } from "@/lib/staff-presence-shared";
import { StaffHeader, StaffLinkInactive } from "@/components/participant/staff-page";
import { getEventByReceptionToken, getReceptionList } from "@/lib/reception";
import { hasFeature } from "@/lib/entitlements";
import { ReceptionPanel } from "@/components/reception-panel";
import {
  staffBadgeLabel,
  staffCheckInByQr,
  staffCheckInById,
  staffUndoCheckIn,
} from "./actions";

export default async function StaffReceptionPage({
  params,
}: {
  params: Promise<{ slug: string; token: string }>;
}) {
  const { slug, token } = await params;

  const event = await getEventByReceptionToken(token);
  if (!event) {
    return <StaffLinkInactive message="Ten link recepcji wygasł lub został odwołany przez organizatora." />;
  }

  const [attendees, badgesEnabled] = await Promise.all([
    getReceptionList(event.id),
    hasFeature(event.organization_id, "badges"),
  ]);

  const checkInByQr = staffCheckInByQr.bind(null, token);
  const checkInById = staffCheckInById.bind(null, token);
  const undoCheckIn = staffUndoCheckIn.bind(null, token);
  const badgeLabel = staffBadgeLabel.bind(null, token);

  return (
    <main>
      <StaffHeader icon={ClipboardCheck} kind="Recepcja" title={event.name} />
      <div className="mx-auto w-full max-w-2xl">
        <ReceptionPanel
          attendees={attendees}
          checkInByQrAction={checkInByQr}
          checkInByIdAction={checkInById}
          undoCheckInAction={undoCheckIn}
          presenceRequest={{ scope: "reception", token }}
          presenceUrl={eventStaffPresenceUrl(buildEventBasePath(slug, getOrigin(await headers())))}
          badgeLabelAction={badgesEnabled ? badgeLabel : undefined}
          stickyTopClass="top-0"
        />
      </div>
    </main>
  );
}
