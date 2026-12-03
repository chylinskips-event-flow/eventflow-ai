import Link from "next/link";
import { notFound } from "next/navigation";
import { Clock, DoorOpen, Upload, UserCheck, Users } from "lucide-react";
import { StatTile } from "@/components/admin-section";
import { getOwnEvent } from "@/lib/events";
import { getEventAttendees } from "@/lib/attendees";
import { AttendeeList } from "./attendee-list";
import { BadgesButton } from "../badges/badges-button";
import { featureGate } from "@/lib/entitlements";
import { PageShell } from "@/components/page-shell";
import { buttonVariants } from "@/components/ui/button";
import { attendeeTabs } from "@/lib/organizer-tabs";
import { resolveTabKey } from "@/lib/url-tabs";

export default async function EventAttendeesPage({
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

  const badgesGate = await featureGate(event.organization_id, "badges");

  // Sortowanie: najnowsze zgłoszenia na górze (getEventAttendees już sortuje
  // po created_at desc). Bez paginacji na tym etapie — przy większej skali
  // (setki/tysiące uczestników na event) warto rozważyć ją w przyszłości,
  // ale dla MVP to prawdopodobnie nie jest jeszcze problem.
  const attendees = await getEventAttendees(eventId);
  const count = (status: string) => attendees.filter((a) => a.status === status).length;
  const { tabs, defaultTab } = attendeeTabs({
    pending: count("pending"),
    approved: count("approved"),
    rejected: count("rejected"),
  });

  const approved = attendees.filter((a) => a.status === "approved");
  const onSite = approved.filter((a) => a.checked_in_at).length;
  const ticketsSent = approved.filter((a) => a.ticket_sent_at).length;
  const pending = count("pending");
  const rejected = count("rejected");

  return (
    <PageShell
      icon={Users}
      title="Uczestnicy"
      description="Zgłoszenia, zatwierdzanie, bilety i dane kontaktowe uczestników."
      actions={
        <>
          <Link href={`/admin/events/${eventId}/attendees/import`} className={buttonVariants({ variant: "outline" })}>
            <Upload className="mr-1.5 size-4" />
            Import gości
          </Link>
          {badgesGate.ok && <BadgesButton eventId={eventId} />}
        </>
      }
    >
      {attendees.length > 0 && (
        <div className="grid grid-cols-2 gap-2 sm:gap-3 lg:grid-cols-4">
          <StatTile
            icon={Users}
            label="Zgłoszenia"
            value={attendees.length}
            hint={rejected > 0 ? `odrzucone: ${rejected}` : undefined}
          />
          <StatTile
            icon={UserCheck}
            label="Zatwierdzeni"
            value={approved.length}
            hint={`z biletem: ${ticketsSent}`}
          />
          <StatTile
            icon={DoorOpen}
            label="Na miejscu"
            value={onSite}
            hint={
              approved.length > 0
                ? `${Math.round((onSite / approved.length) * 100)}%`
                : undefined
            }
          />
          <StatTile
            icon={Clock}
            label="Do decyzji"
            value={pending}
            hint={pending > 0 ? undefined : "wszystko jasne"}
          />
        </div>
      )}
      <AttendeeList
        eventId={eventId}
        attendees={attendees}
        tabs={tabs}
        defaultTab={defaultTab}
        initialTab={resolveTabKey(tab, tabs.map((t) => t.key), defaultTab)}
      />
    </PageShell>
  );
}
