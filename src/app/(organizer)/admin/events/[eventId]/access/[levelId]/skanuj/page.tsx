import { DoorOpen } from "lucide-react";
import { notFound } from "next/navigation";
import { getOwnEvent } from "@/lib/events";
import { getAccessAttendees, getEventAccessLevel } from "@/lib/access-levels";
import { ACCESS_PANEL_LABELS } from "@/lib/access-levels-shared";
import { MealPanel } from "@/components/meal-panel";
import { PageShell } from "@/components/page-shell";
import {
  organizerAccessPresence,
  organizerCheckInById,
  organizerCheckInByQr,
  organizerUndoCheckIn,
} from "../../actions";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export default async function AccessScanPage({
  params,
}: {
  params: Promise<{ eventId: string; levelId: string }>;
}) {
  const { eventId, levelId } = await params;
  if (!UUID.test(levelId)) notFound();
  const event = await getOwnEvent(eventId);
  if (!event) notFound();
  const level = await getEventAccessLevel(eventId, levelId);
  if (!level) notFound();
  const attendees = await getAccessAttendees(level);

  return (
    <PageShell back={{ href: `/admin/events/${eventId}/access`, label: "Wejścia" }} icon={DoorOpen} title={level.name}>
      <div className="-mx-4">
        <MealPanel
          mealName={level.name}
          attendees={attendees}
          redeemByQrAction={organizerCheckInByQr.bind(null, eventId, levelId)}
          redeemByIdAction={organizerCheckInById.bind(null, eventId, levelId)}
          undoAction={organizerUndoCheckIn.bind(null, eventId, levelId)}
          presenceAction={organizerAccessPresence.bind(null, eventId, levelId)}
          labels={ACCESS_PANEL_LABELS}
          stickyTopClass="top-14"
          stickyBgClass="bg-[color-mix(in_oklab,var(--muted)_30%,var(--background))]"
        />
      </div>
    </PageShell>
  );
}
