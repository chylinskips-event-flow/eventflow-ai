import { Ban, CalendarDays, Radio, Users } from "lucide-react";
import { auditLog, requireSuperAdmin } from "@/lib/platform-admin";
import { listEvents } from "@/lib/platform-data";
import { StatTile } from "@/components/admin-section";
import { PlatformEventTable } from "../event-table";
import { PlatformHeading } from "../platform-heading";

export default async function PlatformEventsPage() {
  const actor = await requireSuperAdmin();
  const events = await listEvents();
  await auditLog(actor, "view_events", { type: "platform" }, { count: events.length });

  const publicNow = events.filter((e) => e.status === "published" || e.status === "live").length;
  const attendees = events.reduce((sum, e) => sum + e.attendees, 0);
  const suspended = events.filter((e) => e.suspension || e.organization_suspended).length;

  return (
    <>
      <PlatformHeading
        icon={CalendarDays}
        title="Eventy"
        description="Bez usuniętych. Zawieszony event znika z publicznego dostępu."
      />
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatTile icon={CalendarDays} label="Eventy" value={events.length} />
        <StatTile icon={Radio} label="Opublikowane i trwające" value={publicNow} />
        <StatTile
          icon={Users}
          label="Uczestnicy łącznie"
          value={new Intl.NumberFormat("pl-PL").format(attendees)}
        />
        <StatTile icon={Ban} label="Zawieszone" value={suspended} />
      </div>
      <PlatformEventTable events={events} />
    </>
  );
}
