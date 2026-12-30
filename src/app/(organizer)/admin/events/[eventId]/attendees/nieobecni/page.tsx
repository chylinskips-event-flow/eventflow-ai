import { notFound } from "next/navigation";
import { AlertTriangle, CalendarClock, Database, UserX } from "lucide-react";
import { EmptyList } from "@/components/admin-section";
import { PageShell } from "@/components/page-shell";
import { getOwnEvent } from "@/lib/events";
import { getEventTerms } from "@/lib/no-show-core";
import { chargeView } from "@/lib/no-show-charges";
import { getNoShowCharges } from "@/lib/registration-terms";
import { ChargesPanel } from "./charges-panel";

export default async function NoShowChargesPage({ params }: { params: Promise<{ eventId: string }> }) {
  const { eventId } = await params;
  const event = await getOwnEvent(eventId);
  if (!event) notFound();
  const list = await getNoShowCharges(event);

  return (
    <PageShell
      back={{ href: `/admin/events/${eventId}/attendees`, label: "Uczestnicy" }}
      icon={UserX}
      title="Nieobecni do obciążenia"
      description="Osoby, które zaakceptowały opłatę za nieobecność i nie przyszły albo odwołały rezerwację po terminie."
    >
      {!list.available ? (
        <EmptyList
          icon={Database}
          title="Lista jest jeszcze niedostępna."
          text="Ta funkcja wymaga aktualizacji bazy danych. Skontaktuj się z administratorem."
        />
      ) : !list.ended ? (
        <EmptyList
          icon={CalendarClock}
          title="Lista pojawi się po zakończeniu wydarzenia."
          text={
            <>
              Znajdą się na niej osoby zatwierdzone, których recepcja nie zameldowała, oraz te, które odwołały rezerwację
              po terminie. Dlatego w dniu wydarzenia melduj uczestników na recepcji.
              {!getEventTerms(event) && " Opłata za nieobecność jest teraz wyłączona w ustawieniach wydarzenia."}
            </>
          }
        />
      ) : (
        <>
          {list.checkedInCount === 0 && list.charges.length > 0 && (
            <p className="flex items-start gap-2 rounded-xl bg-amber-50 px-3 py-2 text-sm text-amber-900 dark:bg-amber-950/40 dark:text-amber-200">
              <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
              Na tym wydarzeniu nikogo nie zameldowano, więc lista obejmuje także osoby, które przyszły. Sprawdź obecność,
              zanim kogoś obciążysz.
            </p>
          )}
          <ChargesPanel
            eventId={eventId}
            charges={list.charges.map((c) => chargeView(c, event.timezone))}
            acceptedCount={list.acceptedCount}
          />
        </>
      )}
    </PageShell>
  );
}
