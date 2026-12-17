import { DoorOpen } from "lucide-react";
import { headers } from "next/headers";
import { getOrigin } from "@/lib/request-origin";
import { buildEventBasePath } from "@/lib/event-url";
import { eventStaffPresenceUrl } from "@/lib/staff-presence-shared";
import { StaffHeader, StaffLinkInactive } from "@/components/participant/staff-page";
import { getAccessAttendees, getAccessLevelByToken } from "@/lib/access-levels";
import { ACCESS_PANEL_LABELS } from "@/lib/access-levels-shared";
import { MealPanel } from "@/components/meal-panel";
import { staffCheckInById, staffCheckInByQr, staffUndoCheckIn } from "./actions";

export default async function StaffAccessPage({
  params,
}: {
  params: Promise<{ slug: string; token: string }>;
}) {
  const { slug, token } = await params;

  const found = await getAccessLevelByToken(token);
  if (!found) {
    return <StaffLinkInactive message="Ten link obsługi wejścia został wyłączony przez organizatora." />;
  }

  const { level, event } = found;
  const attendees = await getAccessAttendees(level);

  return (
    <main>
      <StaffHeader icon={DoorOpen} kind="Obsługa wejścia" eventName={event.name} title={level.name} />
      <div className="mx-auto w-full max-w-2xl">
        <MealPanel
          mealName={level.name}
          attendees={attendees}
          redeemByQrAction={staffCheckInByQr.bind(null, token)}
          redeemByIdAction={staffCheckInById.bind(null, token)}
          undoAction={staffUndoCheckIn.bind(null, token)}
          presenceRequest={{ scope: "access", token }}
          presenceUrl={eventStaffPresenceUrl(buildEventBasePath(slug, getOrigin(await headers())))}
          labels={ACCESS_PANEL_LABELS}
          stickyTopClass="top-0"
        />
      </div>
    </main>
  );
}
