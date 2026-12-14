import { notFound } from "next/navigation";
import { CalendarCheck, Camera, Mic, Plus } from "lucide-react";
import { PageShell } from "@/components/page-shell";
import { EmptyList, StatTile } from "@/components/admin-section";
import { getOwnEvent } from "@/lib/events";
import { getEventSessions } from "@/lib/sessions";
import { getEventSpeakers } from "@/lib/speakers";
import { Button } from "@/components/ui/button";
import { SpeakerFormDialog } from "./speaker-form-dialog";
import { SpeakerCard } from "./speaker-card";
import { PremiereNotice } from "../premiere-notice";

export default async function EventSpeakersPage({
  params,
}: {
  params: Promise<{ eventId: string }>;
}) {
  const { eventId } = await params;
  const event = await getOwnEvent(eventId);

  if (!event) {
    notFound();
  }

  const [speakers, sessions] = await Promise.all([
    getEventSpeakers(eventId),
    getEventSessions(eventId),
  ]);

  // Udział w agendzie: ile sesji prowadzi prelegent i w ilu jest moderatorem.
  const usage = new Map<string, { sessions: number; moderated: number }>();
  for (const session of sessions) {
    for (const entry of session.speakers) {
      const current = usage.get(entry.speaker.id) ?? { sessions: 0, moderated: 0 };
      current.sessions += 1;
      if (entry.role === "moderator") current.moderated += 1;
      usage.set(entry.speaker.id, current);
    }
  }

  const withPhoto = speakers.filter((speaker) => speaker.photo_url).length;
  const inAgenda = speakers.filter((speaker) => usage.has(speaker.id)).length;
  const withoutSessions = speakers.length - inAgenda;

  return (
    <PageShell
      icon={Mic}
      title="Prelegenci"
      description="Osoby występujące na wydarzeniu. Pojawią się na stronie i w agendzie."
      actions={
        <SpeakerFormDialog
          eventId={eventId}
          trigger={
            <Button>
              <Plus aria-hidden="true" />
              Dodaj prelegenta
            </Button>
          }
        />
      }
    >
      <PremiereNotice eventId={eventId} event={event} kind="program" />
      {speakers.length === 0 ? (
        <EmptyList
          icon={Mic}
          title="Nie masz jeszcze żadnych prelegentów."
          text="Dodaj osoby występujące na wydarzeniu, a potem przypisz je do sesji w agendzie."
        />
      ) : (
        <>
          <div className="grid grid-cols-3 gap-2 sm:gap-3">
            <StatTile icon={Mic} label="Prelegenci" value={speakers.length} />
            <StatTile
              icon={CalendarCheck}
              label="W agendzie"
              value={inAgenda}
              hint={withoutSessions > 0 ? `${withoutSessions} bez sesji` : "wszyscy"}
            />
            <StatTile
              icon={Camera}
              label="Ze zdjęciem"
              value={withPhoto}
              hint={withPhoto < speakers.length ? `brak: ${speakers.length - withPhoto}` : "wszyscy"}
            />
          </div>
          <ul className="grid gap-3 lg:grid-cols-2">
            {speakers.map((speaker) => (
              <li key={speaker.id}>
                <SpeakerCard
                  eventId={eventId}
                  speaker={speaker}
                  sessionCount={usage.get(speaker.id)?.sessions ?? 0}
                  moderatedCount={usage.get(speaker.id)?.moderated ?? 0}
                />
              </li>
            ))}
          </ul>
        </>
      )}
    </PageShell>
  );
}
