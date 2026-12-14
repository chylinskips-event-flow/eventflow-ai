import { notFound } from "next/navigation";
import Link from "next/link";
import { CalendarDays, Clock, Mic, Plus } from "lucide-react";
import { PageShell } from "@/components/page-shell";
import { EmptyList, StatTile } from "@/components/admin-section";
import { formatTime, getDateGroupKey, pluralizePl } from "@/lib/format";
import { getOwnEvent } from "@/lib/events";
import { getEventSessions } from "@/lib/sessions";
import { getEventSpeakers } from "@/lib/speakers";
import { Button } from "@/components/ui/button";
import { SessionFormDialog } from "./session-form-dialog";
import { SessionList } from "./session-list";
import { PremiereNotice } from "../premiere-notice";

export default async function EventSessionsPage({
  params,
}: {
  params: Promise<{ eventId: string }>;
}) {
  const { eventId } = await params;
  const event = await getOwnEvent(eventId);

  if (!event) {
    notFound();
  }

  const [sessions, speakers] = await Promise.all([
    getEventSessions(eventId),
    getEventSpeakers(eventId),
  ]);

  const dayCount = new Set(
    sessions.filter((session) => session.starts_at).map((session) => getDateGroupKey(session.starts_at, event.timezone)),
  ).size;
  const timed = sessions.filter((session) => session.starts_at);
  const firstStart = timed[0]?.starts_at ?? null;
  const lastEnd = timed.reduce<string | null>((latest, session) => {
    const end = session.ends_at ?? session.starts_at;
    return !latest || (end && new Date(end) > new Date(latest)) ? end : latest;
  }, null);
  const assignedSpeakers = new Set(
    sessions.flatMap((session) => session.speakers.map((entry) => entry.speaker.id)),
  ).size;
  const programRange =
    firstStart && lastEnd
      ? `${formatTime(firstStart, event.timezone)} – ${formatTime(lastEnd, event.timezone)}`
      : "—";

  return (
    <PageShell
      icon={CalendarDays}
      title="Agenda"
      description="Sesje, sale i godziny. Uczestnicy dodają je do swojej agendy."
      actions={
        <SessionFormDialog
          eventId={eventId}
          eventTimezone={event.timezone}
          eventStartsAt={event.starts_at}
          speakers={speakers}
          existingSessions={sessions}
          roomNames={event.room_names ?? []}
          trigger={
            <Button>
              <Plus aria-hidden="true" />
              Dodaj sesję
            </Button>
          }
        />
      }
    >
      <PremiereNotice eventId={eventId} event={event} kind="program" />

      {sessions.length === 0 ? (
        <EmptyList
          icon={CalendarDays}
          title="Nie masz jeszcze żadnych sesji w agendzie."
          text={
            speakers.length === 0 ? (
              <>
                Zacznij od{" "}
                <Link href={`/admin/events/${eventId}/speakers`} className="font-medium text-primary underline-offset-4 hover:underline">
                  dodania prelegentów
                </Link>
                , a potem ułóż sesje z godzinami i salami.
              </>
            ) : (
              "Ułóż program: godziny, sale i prelegentów. Uczestnicy zobaczą go na stronie wydarzenia."
            )
          }
        />
      ) : (
        <>
        <div className="grid grid-cols-3 gap-2 sm:gap-3">
          <StatTile
            icon={CalendarDays}
            label="Sesje"
            value={sessions.length}
            hint={dayCount > 1 ? `${dayCount} dni` : undefined}
          />
          <StatTile icon={Clock} label="Program" value={programRange} />
          <StatTile
            icon={Mic}
            label="Prelegenci"
            value={assignedSpeakers}
            hint={`z ${speakers.length} ${pluralizePl(speakers.length, ["dodanego", "dodanych", "dodanych"])}`}
          />
        </div>
        <SessionList
          eventId={eventId}
          sessions={sessions}
          speakers={speakers}
          roomNames={event.room_names ?? []}
          timezone={event.timezone}
        />
        </>
      )}
    </PageShell>
  );
}
