import { headers } from "next/headers";
import { notFound, redirect } from "next/navigation";
import Link from "next/link";
import { CalendarDays, Clock, LogIn, MapPin, Tag } from "lucide-react";
import { getRegistrationUnavailableReason } from "@/lib/events";
import { getPublicEventBySlug, getPublicSessionById } from "@/lib/public-event-cache";
import { getSessionLiveCached, LIVE_TTL_S } from "@/lib/engagement-live";
import { getCurrentAttendee } from "@/lib/attendee-session";
import { isProgramVisible } from "@/lib/event-stages";
import { getOrigin } from "@/lib/request-origin";
import { buildEventInternalPath } from "@/lib/event-url";
import { formatDay, formatTimeRange, getCurrentTimestamp, isSessionOngoing } from "@/lib/format";
import { hasFeature } from "@/lib/entitlements";
import { getParticipantEngagement } from "@/lib/engagement";
import { canAskQuestions, canRateSession, type EventStatus } from "@/lib/engagement-core";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { SectionHero } from "@/components/participant/section-hero";
import type { Session } from "@/lib/sessions";
import { SessionEngagement } from "./session-engagement";
import { ReturnAccessLink } from "../../return-access-link";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export default async function SessionPage({
  params,
}: {
  params: Promise<{ slug: string; sessionId: string }>;
}) {
  const { slug, sessionId } = await params;
  const origin = getOrigin(await headers());
  const eventRoot = buildEventInternalPath(slug, "", origin) || "/";
  const agendaHref = buildEventInternalPath(slug, "/agenda", origin);

  const validSessionId = UUID.test(sessionId);
  // Wspólny stan sali (cache, ten sam co odświeżanie …/state) nie zależy od uczestnika ani od wiersza
  // wydarzenia — startuje razem z nimi. Przy przekierowaniu albo widoku gościa wynik po prostu przepada.
  // Błąd cache = null (niżej świeży odczyt), więc nic tu nie zostaje bez obsługi.
  const livePromise = validSessionId ? getSessionLiveCached(slug, sessionId).catch(() => null) : null;
  const eventPromise = getPublicEventBySlug(slug);
  // Sesja z cache wydarzenia, gdy tylko znamy id wydarzenia — równolegle ze sprawdzaniem uczestnika.
  // Błąd zgłasza dopiero `await` niżej (w tym samym miejscu co dawniej); tu tylko bez „unhandled rejection”.
  const sessionPromise = validSessionId
    ? eventPromise.then((e) => (e ? getPublicSessionById(e.id, sessionId) : null))
    : null;
  sessionPromise?.catch(() => {});
  const [attendee, event] = await Promise.all([getCurrentAttendee(slug), eventPromise]);
  if (!event) redirect(eventRoot);
  if (!validSessionId) notFound();
  // Program ukryty do premiery etapu (event-stages.ts) — sesje nie istnieją dla gości i uczestników.
  if (!isProgramVisible(event)) notFound();

  if (!attendee) {
    // Np. wejście z kodu QR na rzutniku na telefonie bez zalogowanego uczestnika —
    // zamiast cichego przekierowania mówimy, co zrobić.
    const isPublic = event.status === "published" || event.status === "live";
    if (!isPublic) redirect(eventRoot);
    const session = await sessionPromise;
    if (!session) notFound();
    const canRegister = getRegistrationUnavailableReason(event) === null;
    const timeRange = formatTimeRange(session.starts_at, session.ends_at, event.timezone);
    return (
      <main className="mx-auto flex w-full max-w-2xl flex-col gap-5 p-4 pb-8">
        <SectionHero
          eyebrow={event.name}
          backgroundSrc={event.banner_url}
          headline={session.title}
          subtitle={
            session.starts_at
              ? `${formatDay(session.starts_at, event.timezone)}${timeRange ? `, ${timeRange}` : ""}${session.room ? ` · ${session.room}` : ""}`
              : undefined
          }
          backHref={eventRoot}
          backLabel="Strona wydarzenia"
        />
        <Card>
          <CardContent className="flex flex-col gap-4">
            <div className="flex items-start gap-3">
              <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
                <LogIn className="size-5" aria-hidden="true" />
              </span>
              <div className="flex flex-col gap-1">
                <p className="font-medium">Aby zadawać pytania i głosować, wejdź jako uczestnik.</p>
                <p className="text-sm text-muted-foreground">
                  Jesteś już zarejestrowany? Otwórz na tym telefonie link z maila potwierdzającego
                  rejestrację (albo zeskanuj kod QR ze swojego biletu), a potem wróć do tej strony.
                </p>
              </div>
            </div>
            <div className="flex flex-col gap-2 sm:flex-row">
              {canRegister && (
                <Button asChild className="sm:flex-1">
                  <Link href={buildEventInternalPath(slug, "/register", origin)}>Zarejestruj się</Link>
                </Button>
              )}
              <Button asChild variant="outline" className="sm:flex-1">
                <Link href={eventRoot}>Strona wydarzenia</Link>
              </Button>
            </div>
            <ReturnAccessLink slug={slug} origin={origin} />
          </CardContent>
        </Card>
      </main>
    );
  }
  if (event.id !== attendee.event_id) redirect(eventRoot);

  const session = await sessionPromise;
  if (!session) notFound();

  const status = event.status as EventStatus;
  // Plan (live_qa), pytania i ankieta z cache sali — tego samego wpisu co odświeżanie (…/state), bez
  // drugiego odczytu. Przy błędzie cache świeży odczyt. Autor nowego pytania widzi je po przeładowaniu
  // (askQuestion wygasza wpis); głosy i odpowiedź w ankiecie są w „moich” danych, czytanych zawsze świeżo.
  const live = await livePromise;
  const access = live?.access?.event.id === event.id ? live.access : null;
  // unstable_cache po wygaśnięciu oddaje stary wpis i odświeża go w tle — po przerwie w ruchu mógłby
  // być sprzed wielu minut (np. z pytaniem już ukrytym przez moderatora). Za stary wpis = świeży odczyt.
  const liveAgeMs = live ? Date.now() - Date.parse(live.asOf) : Infinity;
  const sharedFresh = access && liveAgeMs <= 2 * LIVE_TTL_S * 1000 ? (live?.shared ?? null) : null;
  const liveQa = access ? access.liveQa : await hasFeature(event.organization_id, "live_qa");
  const engagement = liveQa
    ? await getParticipantEngagement(session.id, attendee.id, sharedFresh)
    : null;
  const now = new Date(getCurrentTimestamp());
  const isOngoing = status === "live" && isSessionOngoing(session, now.getTime());
  const timeRange = formatTimeRange(session.starts_at, session.ends_at, event.timezone);

  const facts = [
    session.starts_at && {
      icon: CalendarDays,
      label: "Kiedy",
      value: `${formatDay(session.starts_at, event.timezone)}${timeRange ? `, ${timeRange}` : ""}`,
    },
    session.room && { icon: MapPin, label: "Sala", value: session.room },
    session.track && { icon: Tag, label: "Ścieżka", value: session.track },
  ].filter(Boolean) as { icon: typeof Clock; label: string; value: string }[];

  return (
    <main className="mx-auto flex w-full max-w-2xl flex-col gap-5 p-4 pb-8">
      <SectionHero
        eyebrow={event.name}
        backgroundSrc={event.banner_url}
        callout={isOngoing ? "● Trwa teraz" : undefined}
        headline={session.title}
        backHref={agendaHref}
        backLabel="Agenda"
      />

      {(facts.length > 0 || session.description || session.speakers.length > 0) && (
        <Card>
          <CardContent className="flex flex-col gap-5">
            {facts.length > 0 && (
              <dl className="flex flex-wrap gap-2">
                {facts.map(({ icon: Icon, label, value }) => (
                  <div key={label} className="flex grow basis-40 items-start gap-2.5 rounded-xl bg-muted/60 p-3">
                    <Icon className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden="true" />
                    <div className="min-w-0">
                      <dt className="text-xs text-muted-foreground">{label}</dt>
                      <dd className="text-sm font-medium">{value}</dd>
                    </div>
                  </div>
                ))}
              </dl>
            )}
            {session.description && (
              <p className="text-sm leading-relaxed whitespace-pre-line text-muted-foreground">{session.description}</p>
            )}
            {session.speakers.length > 0 && <SessionSpeakers speakers={session.speakers} />}
          </CardContent>
        </Card>
      )}

      {engagement && (
        <SessionEngagement
          slug={slug}
          sessionId={session.id}
          engagement={engagement}
          stateUrl={buildEventInternalPath(slug, `/agenda/${session.id}/state`, origin)}
          canAsk={canAskQuestions(status)}
          questionsEnabled={session.questions_enabled !== false}
          canRate={canRateSession(session, status, now)}
          autoRefresh={status === "live" || status === "published"}
          refreshWindow={{ eventLive: status === "live", startsAt: session.starts_at, endsAt: session.ends_at }}
          speakers={session.speakers.map(({ speaker }) => ({
            id: speaker.id,
            name: [speaker.first_name, speaker.last_name].filter(Boolean).join(" ") || "Prelegent",
          }))}
        />
      )}
    </main>
  );
}

function SessionSpeakers({ speakers }: { speakers: Session["speakers"] }) {
  return (
    <section aria-label="Prowadzący" className="flex flex-col gap-2">
      <h2 className="text-xs font-semibold tracking-wider text-muted-foreground uppercase">Prowadzący</h2>
      <ul className="flex flex-col gap-2">
        {speakers.map(({ speaker, role }) => {
          const name = [speaker.first_name, speaker.last_name].filter(Boolean).join(" ") || "Prelegent";
          const initials = [speaker.first_name, speaker.last_name]
            .map((p) => p?.[0] ?? "")
            .join("")
            .toUpperCase();
          const meta = speaker.company;
          return (
            <li key={speaker.id} className="flex items-center gap-3">
              <Avatar className="size-10">
                {speaker.photo_url && <AvatarImage src={speaker.photo_url} alt="" className="object-cover" />}
                <AvatarFallback className="bg-primary/10 text-xs font-semibold text-primary">
                  {initials || "?"}
                </AvatarFallback>
              </Avatar>
              <div className="min-w-0">
                <p className="text-sm font-medium">
                  {name}
                  {role === "moderator" && (
                    <span className="ml-1.5 rounded-full bg-muted px-2 py-0.5 text-[11px] font-medium text-muted-foreground">
                      moderacja
                    </span>
                  )}
                </p>
                {meta && <p className="truncate text-xs text-muted-foreground">{meta}</p>}
              </div>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
