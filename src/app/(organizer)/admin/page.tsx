import Link from "next/link";
import { redirect } from "next/navigation";
import { ArrowRight, CalendarDays, CalendarPlus, Layers, MapPin, Plus, Users } from "lucide-react";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { getOwnOrganization } from "@/lib/organizations";
import { eventHomePath, hasOrgWideAccess, scopeIncludes } from "@/lib/org-roles";
import { getOrganizationEvents, type Event } from "@/lib/events";
import { getSeriesNames } from "@/lib/event-series";
import { formatDateTimeRange, pluralizePl } from "@/lib/format";
import { getEventThemeStyle } from "@/lib/event-theme";
import { eventTimingLabel } from "@/lib/event-timing";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { CopyEventLink } from "@/components/copy-event-link";
import { HeroBackdrop } from "@/components/participant/hero-backdrop";
import { getPlanSelection } from "@/lib/entitlements";
import { findPublicPlan } from "@/lib/plans-public";
import { SignupSteps, STEPS_WITH_PLAN } from "@/components/signup-steps";
import { OrganizerTopBar } from "./organizer-top-bar";

const STATUS_LABELS: Record<Event["status"], string> = {
  draft: "Szkic",
  published: "Opublikowany",
  live: "Na żywo",
  completed: "Zakończony",
  archived: "Zarchiwizowany",
};

const STATUS_VARIANTS: Record<Event["status"], "secondary" | "success" | "indigo"> = {
  draft: "secondary",
  published: "success",
  live: "indigo",
  completed: "secondary",
  archived: "secondary",
};

/** Kolejność na liście: najpierw trwające i nadchodzące, potem szkice, na końcu zakończone. */
const STATUS_ORDER: Record<Event["status"], number> = {
  live: 0,
  published: 1,
  draft: 2,
  completed: 3,
  archived: 4,
};

function initialsOf(name: string) {
  return (
    name
      .split(/\s+/)
      .filter((w) => /\p{L}/u.test(w[0] ?? ""))
      .slice(0, 2)
      .map((w) => w[0]!.toUpperCase())
      .join("") || "E"
  );
}

export default async function OrganizerAdminPage({
  searchParams,
}: {
  searchParams: Promise<{ pakiet?: string }>;
}) {
  const [organization, supabase, { pakiet }] = await Promise.all([getOwnOrganization("reception", { allEvents: false }), createClient(), searchParams]);
  // Nowe wydarzenia: właściciel albo organizator z dostępem do wszystkich wydarzeń.
  const canEdit = organization ? hasOrgWideAccess(organization.role, organization.eventIds) : false;

  if (!organization) {
    redirect("/onboarding");
  }

  const {
    data: { user },
  } = await supabase.auth.getUser();
  const [allEvents, seriesNames] = await Promise.all([
    getOrganizationEvents(organization.id),
    getSeriesNames(organization.id),
  ]);
  // Członek zespołu z dostępem do wybranych wydarzeń widzi tylko je.
  const events = allEvents.filter((e) => scopeIncludes(organization.eventIds, e.id));
  // Powitanie po założeniu konta z cennika (?pakiet=) — tylko gdy ten pakiet naprawdę obowiązuje.
  const welcomePlan = pakiet ? await findPublicPlan(pakiet) : null;
  const welcome = welcomePlan && (await getPlanSelection(organization.id)) === welcomePlan.key ? welcomePlan : null;

  // Liczba zarejestrowanych na kartę — lekkie zapytania count (head), równolegle.
  // Wydarzenia pochodzą z organizacji zalogowanego, więc service_role nie poszerza dostępu.
  const admin = createAdminClient();
  const counts = await Promise.all(
    events.map((event) =>
      admin
        .from("attendees")
        .select("id", { count: "exact", head: true })
        .eq("event_id", event.id)
        .then(({ count }) => count ?? 0),
    ),
  );
  const rows = events
    .map((event, i) => ({ event, attendees: counts[i] }))
    .sort((a, b) => STATUS_ORDER[a.event.status] - STATUS_ORDER[b.event.status]);

  return (
    <div className="flex min-h-screen flex-col bg-muted/30">
      <OrganizerTopBar email={user?.email} />

      <main className="mx-auto flex w-full max-w-6xl flex-1 flex-col gap-6 px-4 py-6 sm:px-6 sm:py-8">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div className="min-w-0">
            <p className="truncate text-sm font-medium text-muted-foreground">{organization.name}</p>
            <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">Twoje wydarzenia</h1>
          </div>
          {canEdit && (
            <Button asChild size="lg" className="rounded-full">
              <Link href="/admin/events/new">
                <Plus className="size-4" aria-hidden="true" />
                Nowe wydarzenie
              </Link>
            </Button>
          )}
        </div>

        {welcome && (
          <section
            role="status"
            aria-label="Konto gotowe"
            className="flex flex-col gap-4 rounded-2xl border border-primary/30 bg-primary/5 p-5 sm:flex-row sm:items-center sm:justify-between"
          >
            <div className="flex flex-col gap-3">
              <SignupSteps steps={STEPS_WITH_PLAN} current={3} />
              <div>
                <p className="font-semibold">Konto gotowe, pakiet {welcome.name} jest aktywny</p>
                <p className="text-sm text-muted-foreground">
                  W okresie testów bez opłat. Ostatni krok: utwórz pierwsze wydarzenie. Pakiet zmienisz w zakładce „Pakiety”.
                </p>
              </div>
            </div>
            <Button asChild className="shrink-0">
              <Link href="/admin/events/new">
                <CalendarPlus className="size-4" aria-hidden="true" />
                Utwórz wydarzenie
              </Link>
            </Button>
          </section>
        )}

        {rows.length === 0 ? (
          canEdit ? (
            <EmptyState />
          ) : (
            <p className="rounded-2xl border bg-card p-6 text-sm text-muted-foreground">Organizacja nie ma jeszcze wydarzeń.</p>
          )
        ) : (
          <ul className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {rows.map(({ event, attendees }) => (
              <li key={event.id}>
                <EventCard
                  event={event}
                  attendees={attendees}
                  seriesName={event.series_id ? (seriesNames.get(event.series_id) ?? null) : null}
                  href={eventHomePath(event.id, organization.role)}
                />
              </li>
            ))}
            {canEdit && (
            <li>
              <Link
                href="/admin/events/new"
                className="flex h-full min-h-48 flex-col items-center justify-center gap-2 rounded-2xl border-2 border-dashed border-muted-foreground/25 p-6 text-center text-sm font-medium text-muted-foreground transition-colors hover:border-primary/50 hover:text-primary"
              >
                <CalendarPlus className="size-6" aria-hidden="true" />
                Dodaj kolejne wydarzenie
              </Link>
            </li>
            )}
          </ul>
        )}
      </main>
    </div>
  );
}

function EventCard({
  event,
  attendees,
  seriesName,
  href,
}: {
  event: Event;
  attendees: number;
  seriesName: string | null;
  href: string;
}) {
  const when = formatDateTimeRange(event.starts_at, event.ends_at, event.timezone) ?? "Termin nieustalony";
  const timing = event.status === "draft" ? null : eventTimingLabel(event);

  return (
    <article className="group relative flex h-full flex-col overflow-hidden rounded-2xl border bg-card shadow-sm transition-shadow hover:shadow-md focus-within:ring-2 focus-within:ring-ring">
      {/* Nagłówek karty w barwach wydarzenia (albo z jego grafiką). */}
      <div
        style={getEventThemeStyle(event.primary_color)}
        className="relative isolate flex h-28 items-end justify-between gap-3 overflow-hidden bg-primary p-4 text-primary-foreground"
      >
        {event.banner_url ? (
          <>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={event.banner_url} alt="" className="absolute inset-0 -z-10 h-full w-full object-cover" />
            <div aria-hidden="true" className="absolute inset-0 -z-10 bg-gradient-to-t from-black/60 to-black/10" />
          </>
        ) : (
          <HeroBackdrop />
        )}
        <div className="relative flex size-12 shrink-0 items-center justify-center overflow-hidden rounded-xl bg-white text-base font-bold text-neutral-900 shadow-sm">
          {event.logo_url ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={event.logo_url} alt="" className="size-full object-contain p-1" />
          ) : (
            initialsOf(event.name)
          )}
        </div>
        <Badge
          variant={STATUS_VARIANTS[event.status]}
          className={event.status === "live" ? "relative animate-pulse" : "relative"}
        >
          {STATUS_LABELS[event.status]}
        </Badge>
      </div>

      <div className="flex flex-1 flex-col gap-3 p-4">
        <h2 className="text-base font-semibold leading-snug">
          {/* Rozciągnięty link: cała karta klikalna, a przycisk kopiowania zostaje osobnym przyciskiem. */}
          <Link href={href} className="after:absolute after:inset-0 focus-visible:outline-none">
            {event.name}
          </Link>
        </h2>
        <dl className="flex flex-col gap-1.5 text-sm text-muted-foreground">
          <div className="flex items-start gap-2">
            <dt className="sr-only">Termin</dt>
            <CalendarDays className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
            <dd>
              {when}
              {timing && <span className="ml-1.5 font-medium text-foreground">· {timing}</span>}
            </dd>
          </div>
          {seriesName && (
            <div className="flex items-start gap-2">
              <dt className="sr-only">Seria</dt>
              <Layers className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
              <dd className="line-clamp-1">Seria: {seriesName}</dd>
            </div>
          )}
          {event.location && (
            <div className="flex items-start gap-2">
              <dt className="sr-only">Miejsce</dt>
              <MapPin className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
              <dd className="line-clamp-1">{event.location}</dd>
            </div>
          )}
          <div className="flex items-start gap-2">
            <dt className="sr-only">Uczestnicy</dt>
            <Users className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
            <dd>
              {attendees} {pluralizePl(attendees, ["uczestnik", "uczestników", "uczestników"])}
            </dd>
          </div>
        </dl>
        <div className="mt-auto flex items-center justify-between gap-2 border-t pt-3">
          <span className="inline-flex items-center gap-1 text-sm font-medium text-primary">
            Zarządzaj <ArrowRight className="size-4 transition-transform group-hover:translate-x-0.5" aria-hidden="true" />
          </span>
          <div className="relative z-10">
            <CopyEventLink slug={event.slug} disabled={event.status === "draft"} />
          </div>
        </div>
      </div>
    </article>
  );
}

function EmptyState() {
  const steps = [
    { title: "Utwórz wydarzenie", text: "Nazwa, adres strony i termin. Resztę uzupełnisz później." },
    { title: "Dodaj program i bilety", text: "Agenda, prelegenci, partnerzy i rodzaje biletów." },
    { title: "Opublikuj i zapraszaj", text: "Udostępnij link, a uczestnicy zarejestrują się sami." },
  ];
  return (
    <div className="flex flex-col items-center gap-6 rounded-2xl border bg-card px-6 py-10 text-center shadow-sm">
      <div className="flex size-14 items-center justify-center rounded-2xl bg-primary/10 text-primary">
        <CalendarPlus className="size-7" aria-hidden="true" />
      </div>
      <div className="flex max-w-md flex-col gap-1">
        <h2 className="text-lg font-semibold">Nie masz jeszcze żadnych wydarzeń</h2>
        <p className="text-sm text-muted-foreground">
          Pierwsze wydarzenie przygotujesz w kilka minut. Powstanie jako szkic, więc nikt go nie zobaczy, dopóki
          go nie opublikujesz.
        </p>
      </div>
      <ol className="grid w-full max-w-3xl gap-3 text-left sm:grid-cols-3">
        {steps.map((step, i) => (
          <li key={step.title} className="flex gap-3 rounded-xl bg-muted/50 p-4">
            <span className="flex size-7 shrink-0 items-center justify-center rounded-full bg-primary text-sm font-semibold text-primary-foreground">
              {i + 1}
            </span>
            <div>
              <p className="text-sm font-medium">{step.title}</p>
              <p className="text-xs text-muted-foreground">{step.text}</p>
            </div>
          </li>
        ))}
      </ol>
    </div>
  );
}
