import { headers } from "next/headers";
import Link from "next/link";
import { redirect } from "next/navigation";
import { CalendarDays } from "lucide-react";
import { getEventBySlugForRegistration } from "@/lib/events";
import { isProgramVisible, PROGRAM_SOON_TEXT } from "@/lib/event-stages";
import { getCurrentAttendee } from "@/lib/attendee-session";
import { getOrigin } from "@/lib/request-origin";
import { buildEventInternalPath } from "@/lib/event-url";
import { getEventSessionsForParticipant } from "@/lib/sessions";
import { getAttendeeAgendaSessionIds } from "@/lib/agenda-items";
import { SectionHero, SectionHeroAction } from "@/components/participant/section-hero";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { AgendaSessionList } from "../agenda/agenda-session-list";

export default async function MyAgendaPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const origin = getOrigin(await headers());
  const eventRoot = buildEventInternalPath(slug, "", origin) || "/";
  const attendee = await getCurrentAttendee(slug);

  if (!attendee) {
    redirect(eventRoot);
  }

  const event = await getEventBySlugForRegistration(slug);

  if (!event) {
    redirect(eventRoot);
  }

  // Prelegenci przychodzą razem z sesjami (nested select).
  // Program ukryty do premiery etapu (event-stages.ts) — bez sesji, z komunikatem „wkrótce”.
  const programVisible = isProgramVisible(event);
  const [allSessions, agendaSessionIds] = await Promise.all([
    programVisible ? getEventSessionsForParticipant(event.id) : Promise.resolve([]),
    getAttendeeAgendaSessionIds(attendee.id),
  ]);

  const sessions = allSessions.filter((session) => agendaSessionIds.has(session.id));

  return (
    <main className="mx-auto flex w-full max-w-2xl flex-col gap-6 p-4">
      <SectionHero
        eyebrow={event.name}
        backgroundSrc={event.banner_url}
        headline="Moja agenda"
        subtitle="Sesje, które zapisałeś do swojego planu."
        backHref={eventRoot}
        actions={
          <SectionHeroAction href={buildEventInternalPath(slug, "/agenda", origin)}>
            <CalendarDays className="size-4" aria-hidden="true" /> Pełna agenda
          </SectionHeroAction>
        }
      />

      {!programVisible ? (
        <Card>
          <CardContent className="py-8 text-center text-sm text-muted-foreground">{PROGRAM_SOON_TEXT}</CardContent>
        </Card>
      ) : sessions.length === 0 ? (
        <Card>
          <CardContent className="flex flex-col items-center gap-4 py-8 text-center">
            <p className="text-sm text-muted-foreground">
              Nie masz jeszcze żadnych sesji w swojej agendzie. Przejdź do
              pełnej agendy i dodaj te, które Cię interesują.
            </p>
            <Button asChild>
              <Link href={buildEventInternalPath(slug, "/agenda", origin)}>Przejdź do pełnej agendy</Link>
            </Button>
          </CardContent>
        </Card>
      ) : (
        <AgendaSessionList
          slug={slug}
          sessions={sessions}
          agendaSessionIds={agendaSessionIds}
          isLive={event.status === "live"}
          timezone={event.timezone}
          sessionHrefBase={buildEventInternalPath(slug, "/agenda", origin)}
        />
      )}
    </main>
  );
}
