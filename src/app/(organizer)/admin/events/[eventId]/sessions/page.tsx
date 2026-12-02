import { notFound } from "next/navigation";
import { CalendarDays } from "lucide-react";
import { PageShell } from "@/components/page-shell";
import { getOwnEvent } from "@/lib/events";
import { getEventSessions } from "@/lib/sessions";
import { getEventSpeakers } from "@/lib/speakers";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { SessionFormDialog } from "./session-form-dialog";
import { SessionList } from "./session-list";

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
          trigger={<Button>Dodaj sesję</Button>}
        />
      }
    >

      {sessions.length === 0 ? (
        <Card>
          <CardContent className="flex flex-col items-center gap-2 py-12 text-center">
            <p className="text-muted-foreground">
              Nie masz jeszcze żadnych sesji w agendzie.
            </p>
          </CardContent>
        </Card>
      ) : (
        <SessionList
          eventId={eventId}
          sessions={sessions}
          speakers={speakers}
          roomNames={event.room_names ?? []}
          timezone={event.timezone}
        />
      )}
    </PageShell>
  );
}
