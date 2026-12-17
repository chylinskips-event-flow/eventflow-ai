import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { CalendarDays } from "lucide-react";
import { getPublicEventBySlug, getPublicSessions } from "@/lib/public-event-cache";
import { isProgramVisible, PROGRAM_SOON_TEXT } from "@/lib/event-stages";
import { getCurrentAttendee } from "@/lib/attendee-session";
import { getOrigin } from "@/lib/request-origin";
import { buildEventInternalPath } from "@/lib/event-url";
import { getAttendeeAgendaSessionIds } from "@/lib/agenda-items";
import { getDateGroupKey } from "@/lib/format";
import { Card, CardContent } from "@/components/ui/card";
import { SectionHero } from "@/components/participant/section-hero";
import { DaySelector } from "./day-selector";
import type { DayOption } from "./day-selector";
import { AgendaSessionList } from "./agenda-session-list";

// Jeden formatter na strefę czasową (tworzenie Intl.DateTimeFormat jest kosztowne, a dni jest kilka
// na każde wyświetlenie agendy).
const shortDayFormatters = new Map<string, Intl.DateTimeFormat>();

function shortDayLabel(
  startsAt: string,
  timezone: string | null,
): string {
  const key = timezone ?? "";
  let formatter = shortDayFormatters.get(key);
  if (!formatter) {
    formatter = new Intl.DateTimeFormat("pl-PL", {
      day: "numeric",
      month: "short",
      ...(timezone ? { timeZone: timezone } : {}),
    });
    // Ograniczenie: strefy pochodzą z danych wydarzeń, więc zbiór jest mały — na wszelki wypadek limit.
    if (shortDayFormatters.size >= 100) shortDayFormatters.clear();
    shortDayFormatters.set(key, formatter);
  }
  return formatter.format(new Date(startsAt));
}

export default async function AgendaPage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ day?: string }>;
}) {
  const { slug } = await params;
  const { day: dayParam } = await searchParams;
  const origin = getOrigin(await headers());
  const eventRoot = buildEventInternalPath(slug, "", origin) || "/";

  // Uczestnik, wydarzenie i „moja agenda” równolegle: agenda startuje, gdy tylko znany jest uczestnik.
  // Kolejność decyzji bez zmian: najpierw brak uczestnika, potem brak wydarzenia, potem błąd agendy.
  const attendeePromise = getCurrentAttendee(slug);
  const eventPromise = getPublicEventBySlug(slug);
  const agendaPromise = attendeePromise.then((a) => (a ? getAttendeeAgendaSessionIds(a.id) : null));
  // Obsłużone niżej (await) — tu tylko, żeby odrzucenie przy wcześniejszym przekierowaniu nie było „nieobsłużone”.
  eventPromise.catch(() => {});
  agendaPromise.catch(() => {});

  const attendee = await attendeePromise;
  if (!attendee) redirect(eventRoot);

  const event = await eventPromise;
  if (!event) redirect(eventRoot);

  // Program ukryty do premiery etapu (event-stages.ts) — bez sesji, z komunikatem „wkrótce”.
  const programVisible = isProgramVisible(event);
  const [sessions, agendaIds] = await Promise.all([
    programVisible ? getPublicSessions(event.id) : Promise.resolve([]),
    agendaPromise,
  ]);
  const agendaSessionIds = agendaIds ?? new Set<string>();

  // Build ordered unique-day list (server-side, no client state needed)
  const dayKeys: string[] = [];
  const firstSessionPerDay = new Map<string, string>(); // key → starts_at

  for (const session of sessions) {
    const key = getDateGroupKey(session.starts_at, event.timezone);
    if (!firstSessionPerDay.has(key)) {
      dayKeys.push(key);
      if (session.starts_at) firstSessionPerDay.set(key, session.starts_at);
    }
  }

  const dateDayKeys = dayKeys.filter((k) => k !== "no-date");
  const isMultiDay = dateDayKeys.length > 1;

  const dayOptions: DayOption[] = isMultiDay
    ? [
        { key: "all", label: "Wszystkie dni" },
        ...dateDayKeys.map((key) => {
          const startsAt = firstSessionPerDay.get(key);
          return {
            key,
            label: startsAt ? shortDayLabel(startsAt, event.timezone) : key,
          };
        }),
        ...(firstSessionPerDay.has("no-date")
          ? [{ key: "no-date", label: "Bez daty" }]
          : []),
      ]
    : [];

  const activeDay = isMultiDay && dayParam ? dayParam : "all";

  return (
    <main className="mx-auto flex w-full max-w-2xl flex-col gap-5 p-4 pb-8">
      <SectionHero
        eyebrow={event.name}
        backgroundSrc={event.banner_url}
        headline="Twój plan na"
        headlineAccent="wyjątkowy dzień"
        subtitle="Prelekcje, panele, warsztaty i networking. Sprawdź, co Cię czeka!"
        imageSrc="/hero/agenda-sala.webp"
        imageAlt="Uczestniczka sprawdza agendę w telefonie podczas wystąpienia"
        backHref={eventRoot}
      />

      {isMultiDay && (
        <DaySelector days={dayOptions} active={activeDay} />
      )}

      {sessions.length === 0 ? (
        <Card>
          <CardContent className="flex flex-col items-center gap-4 py-8 text-center">
            <CalendarDays className="size-10 text-muted-foreground" />
            <p className="text-sm text-muted-foreground">
              {programVisible ? "Organizator jeszcze nie opublikował agendy tego wydarzenia." : PROGRAM_SOON_TEXT}
            </p>
          </CardContent>
        </Card>
      ) : (
        <AgendaSessionList
          slug={slug}
          sessions={sessions}
          agendaSessionIds={agendaSessionIds}
          isLive={event.status === "live"}
          timezone={event.timezone}
          activeDay={activeDay}
          sessionHrefBase={buildEventInternalPath(slug, "/agenda", origin)}
        />
      )}
    </main>
  );
}
