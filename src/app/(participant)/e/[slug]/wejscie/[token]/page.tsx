import { getAccessAttendees, getAccessLevelByToken } from "@/lib/access-levels";
import { ACCESS_PANEL_LABELS } from "@/lib/access-levels-shared";
import { MealPanel } from "@/components/meal-panel";
import { staffCheckInById, staffCheckInByQr, staffUndoCheckIn } from "./actions";

export default async function StaffAccessPage({
  params,
}: {
  params: Promise<{ slug: string; token: string }>;
}) {
  const { token } = await params;

  const found = await getAccessLevelByToken(token);
  if (!found) {
    return (
      <main className="flex min-h-screen flex-col items-center justify-center p-4">
        <div className="w-full max-w-sm rounded-xl border bg-card p-6 text-center">
          <p className="text-sm font-semibold">Link nieaktywny</p>
          <p className="mt-1 text-xs text-muted-foreground">
            Ten link obsługi wejścia został wyłączony przez organizatora.
          </p>
        </div>
      </main>
    );
  }

  const { level, event } = found;
  const attendees = await getAccessAttendees(level);

  return (
    <main>
      <div className="px-4 pt-4 pb-2">
        <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">{event.name}</p>
        <h1 className="text-lg font-semibold leading-tight">{level.name}</h1>
      </div>

      <MealPanel
        mealName={level.name}
        attendees={attendees}
        redeemByQrAction={staffCheckInByQr.bind(null, token)}
        redeemByIdAction={staffCheckInById.bind(null, token)}
        undoAction={staffUndoCheckIn.bind(null, token)}
        labels={ACCESS_PANEL_LABELS}
        stickyTopClass="top-0"
      />
    </main>
  );
}
