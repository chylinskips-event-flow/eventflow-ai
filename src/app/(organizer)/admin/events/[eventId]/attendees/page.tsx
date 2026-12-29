import Link from "next/link";
import { notFound } from "next/navigation";
import { Clock, DoorOpen, Upload, UserCheck, UserX, Users } from "lucide-react";
import { StatTile } from "@/components/admin-section";
import { getOwnEvent } from "@/lib/events";
import { getEventAttendees } from "@/lib/attendees";
import { getPartnerAttendeeLabels } from "@/lib/partner-attendees";
import { getNoShowConfig, hasNoShowColumns } from "@/lib/no-show-core";
import { getEventCancellations, hasAcceptedFees, type AttendeeCancellation } from "@/lib/registration-terms";
import { formatDate } from "@/lib/format";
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

  // Najnowsze zgłoszenia na górze (getEventAttendees sortuje po created_at desc). Lista jest
  // kompletna (stronami po id, ponad limit 1000 wierszy PostgREST), więc kafelki i liczniki
  // zakładek liczone z niej są poprawne. Paginacja/wyszukiwanie po stronie serwera to osobny temat.
  // Oznaczenie „Od partnera” (bilety partnera); stara baza → pusta mapa, lista jak dotąd.
  // Osoby, które same odwołały rezerwację, i lista „Nieobecni do obciążenia” — tylko gdy baza ma migrację.
  const noShowReady = hasNoShowColumns(event);
  const [attendees, partnerLabels, cancelled, showCharges] = await Promise.all([
    getEventAttendees(eventId),
    getPartnerAttendeeLabels(eventId),
    noShowReady ? getEventCancellations(eventId) : ({} as Record<string, AttendeeCancellation>),
    noShowReady && (getNoShowConfig(event).feeNet !== null || hasAcceptedFees(eventId)),
  ]);
  const cancellations = Object.fromEntries(
    Object.entries(cancelled).map(([id, c]) => [id, { date: formatDate(c.cancelledAt, event.timezone) ?? "", late: c.late }]),
  );
  const cancelledCount = attendees.filter((a) => a.status === "rejected" && cancellations[a.id]).length;
  const count = (status: string) => attendees.filter((a) => a.status === status).length;
  const { tabs, defaultTab } = attendeeTabs({
    pending: count("pending"),
    approved: count("approved"),
    rejected: count("rejected"),
    cancelled: cancelledCount,
  });

  const approved = attendees.filter((a) => a.status === "approved");
  const onSite = approved.filter((a) => a.checked_in_at).length;
  const ticketsSent = approved.filter((a) => a.ticket_sent_at).length;
  const pending = count("pending");
  const rejected = count("rejected") - cancelledCount;
  const inactiveHint = [
    rejected > 0 && `odrzucone: ${rejected}`,
    cancelledCount > 0 && `odwołane: ${cancelledCount}`,
  ].filter(Boolean);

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
          {showCharges && (
            <Link href={`/admin/events/${eventId}/attendees/nieobecni`} className={buttonVariants({ variant: "outline" })}>
              <UserX className="mr-1.5 size-4" />
              Nieobecni do obciążenia
            </Link>
          )}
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
            hint={inactiveHint.length > 0 ? inactiveHint.join(", ") : undefined}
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
        partnerLabels={partnerLabels}
        cancellations={cancellations}
        tabs={tabs}
        defaultTab={defaultTab}
        initialTab={resolveTabKey(tab, tabs.map((t) => t.key), defaultTab)}
      />
    </PageShell>
  );
}
