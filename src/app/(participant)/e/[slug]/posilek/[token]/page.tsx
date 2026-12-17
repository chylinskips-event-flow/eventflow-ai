import { UtensilsCrossed } from "lucide-react";
import { headers } from "next/headers";
import { getOrigin } from "@/lib/request-origin";
import { buildEventBasePath } from "@/lib/event-url";
import { eventStaffPresenceUrl } from "@/lib/staff-presence-shared";
import { StaffHeader, StaffLinkInactive } from "@/components/participant/staff-page";
import { getMealAttendees, getMealByToken } from "@/lib/meals";
import { MealPanel } from "@/components/meal-panel";
import { staffRedeemById, staffRedeemByQr, staffUndoRedemption } from "./actions";

export default async function StaffMealPage({
  params,
}: {
  params: Promise<{ slug: string; token: string }>;
}) {
  const { slug, token } = await params;

  const found = await getMealByToken(token);
  if (!found) {
    return <StaffLinkInactive message="Ten link wydawania posiłku został wyłączony przez organizatora." />;
  }

  const { meal, event } = found;
  const attendees = await getMealAttendees(meal);

  return (
    <main>
      <StaffHeader icon={UtensilsCrossed} kind="Wydawanie posiłku" eventName={event.name} title={meal.name} />
      <div className="mx-auto w-full max-w-2xl">
        <MealPanel
          mealName={meal.name}
          attendees={attendees}
          redeemByQrAction={staffRedeemByQr.bind(null, token)}
          redeemByIdAction={staffRedeemById.bind(null, token)}
          undoAction={staffUndoRedemption.bind(null, token)}
          presenceRequest={{ scope: "meal", token }}
          presenceUrl={eventStaffPresenceUrl(buildEventBasePath(slug, getOrigin(await headers())))}
          stickyTopClass="top-0"
        />
      </div>
    </main>
  );
}
