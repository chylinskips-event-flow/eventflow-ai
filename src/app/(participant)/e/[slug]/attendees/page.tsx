import { getCurrentTimestamp } from "@/lib/format";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { UserRound, Users } from "lucide-react";
import { getEventBySlugForRegistration } from "@/lib/events";
import { getCurrentAttendee } from "@/lib/attendee-session";
import { getOrigin } from "@/lib/request-origin";
import { buildEventInternalPath } from "@/lib/event-url";
import { createAdminClient } from "@/lib/supabase/admin";
import { selectAllById } from "@/lib/paginate";
import { getCachedMatches } from "@/lib/matchmaking";
import { getContactStatesForEvent } from "@/lib/contact-requests";
import type { Attendee } from "@/lib/attendees";
import { SectionHero, SectionHeroAction, SectionHeroMedia } from "@/components/participant/section-hero";
import { AttendeeList, type AttendeeListItem } from "./attendee-list";
import {
  RecommendedContacts,
  type RecommendedMatch,
} from "./recommended-contacts";

const REFRESH_LIMIT_MIN = 60;

const collator = new Intl.Collator("pl");

/** Nazwisko, imię (polska kolejność liter), na koniec id — stabilnie przy tych samych nazwiskach. */
function compareByName(a: AttendeeListItem, b: AttendeeListItem): number {
  return (
    collator.compare(a.last_name ?? "", b.last_name ?? "") ||
    collator.compare(a.first_name ?? "", b.first_name ?? "") ||
    (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)
  );
}

function normalizeStr(value: string | null): string {
  return (value ?? "").trim().toLowerCase();
}

// Fallback uzasadnienia gdy reason z LLM jest NULL — wyliczony z danych obu
// profili (wspólne zainteresowania, potem branża).
function buildFallbackReason(self: Attendee, other: Attendee): string {
  const otherInterests = new Set((other.interests ?? []).map(normalizeStr));
  const common = (self.interests ?? []).filter((interest) =>
    otherInterests.has(normalizeStr(interest)),
  );
  if (common.length > 0) {
    return `Łączy Was: ${common.join(", ")}`;
  }
  if (
    self.industry &&
    other.industry &&
    normalizeStr(self.industry) === normalizeStr(other.industry)
  ) {
    return `Wspólna branża: ${other.industry}`;
  }
  return "Podobne cele uczestnictwa.";
}

export default async function AttendeesPage({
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

  // Service_role: lista uczestników jest poza zasięgiem anon key (RLS by ją
  // ukryła). Tożsamość pytającego ustalona już przez getCurrentAttendee z
  // cookie — tutaj tylko czytamy zatwierdzonych i widocznych networkingowo,
  // plus zawsze samego siebie (nawet z networking_visible=false).
  // Komplet stronami po id (PostgREST tnie każdy odczyt do 1000 wierszy — duży event
  // tracił połowę alfabetu i czasem samego pytającego). Błąd bazy rzuca — nie „brak uczestników”.
  const supabase = createAdminClient();
  const rows = await selectAllById<AttendeeListItem>("attendee directory", (after, size) => {
    let q = supabase
      .from("attendees")
      .select(
        "id, first_name, last_name, company, job_title, industry, interests, looking_for, avatar_url, networking_visible, points",
      )
      .eq("event_id", event.id)
      .eq("status", "approved")
      .or(`networking_visible.eq.true,id.eq.${attendee.id}`);
    if (after != null) q = q.gt("id", after);
    return q.order("id").limit(size);
  });
  rows.sort(compareByName);

  // Self pierwszy, reszta alfabetycznie po nazwisku i imieniu (polskie porządkowanie).
  const attendees = [
    ...rows.filter((row) => row.id === attendee.id),
    ...rows.filter((row) => row.id !== attendee.id),
  ];

  // Sekcja "Polecane kontakty" — CZYSTY odczyt cache (zero LLM tutaj).
  // Dodatek do katalogu: chwilowy błąd ukrywa sekcję, nie całą stronę.
  const cachedMatches = await getCachedMatches(event.id, attendee.id).catch((e: unknown) => {
    console.error("[attendees] matches read failed", e instanceof Error ? e.message : "unknown");
    return [];
  });
  const recommended: RecommendedMatch[] = cachedMatches.map((match) => ({
    id: match.attendee.id,
    first_name: match.attendee.first_name,
    last_name: match.attendee.last_name,
    company: match.attendee.company,
    job_title: match.attendee.job_title,
    industry: match.attendee.industry,
    interests: match.attendee.interests ?? [],
    looking_for: match.attendee.looking_for,
    avatar_url: match.attendee.avatar_url,
    reason: match.reason ?? buildFallbackReason(attendee, match.attendee),
    first_question: match.first_question,
  }));

  // Stan przycisku kontaktu dla całej siatki — JEDNO zapytanie zwracające mapę
  // otherId → stan, zamiast odpytywania per karta (N+1).
  // Stany przycisków kontaktu to dodatek: chwilowy błąd nie może zabrać całego katalogu.
  const contactStates = await getContactStatesForEvent(event.id, attendee.id).catch((e: unknown) => {
    console.error("[attendees] contact states read failed", e instanceof Error ? e.message : "unknown");
    return {} as Awaited<ReturnType<typeof getContactStatesForEvent>>;
  });

  let minutesUntilRefresh = 0;
  if (attendee.matches_generated_at) {
    const elapsedMin =
      (getCurrentTimestamp() - new Date(attendee.matches_generated_at).getTime()) / 60000;
    minutesUntilRefresh = Math.max(0, Math.ceil(REFRESH_LIMIT_MIN - elapsedMin));
  }

  // ŚWIADOMY WYJĄTEK od standardu max-w-2xl stron uczestnika: to strona
  // przeglądowa — siatka kart do skanowania (lg:grid-cols-3), której 2xl by
  // nie pomieściło. Pozostałe podstrony uczestnika trzymają max-w-2xl.
  return (
    <main className="mx-auto flex w-full max-w-2xl flex-col gap-6 p-4 pb-8">
      <SectionHero
        eyebrow={event.name}
        backgroundSrc={event.banner_url}
        headline="Uczestnicy"
        subtitle="Poznaj osoby z wydarzenia i poproś o kontakt."
        backHref={eventRoot}
        media={<SectionHeroMedia icon={Users} />}
        actions={
          <SectionHeroAction href={buildEventInternalPath(slug, "/profile", origin)}>
            <UserRound className="size-4" aria-hidden="true" /> Twój profil
          </SectionHeroAction>
        }
      />
      <RecommendedContacts
        slug={slug}
        matches={recommended}
        hasGenerated={attendee.matches_generated_at !== null}
        minutesUntilRefresh={minutesUntilRefresh}
      />
      <AttendeeList
        slug={slug}
        attendees={attendees}
        currentAttendeeId={attendee.id}
        contactStates={contactStates}
        gamificationEnabled={event.gamification_enabled}
        basePath={buildEventInternalPath(slug, "", origin)}
      />
    </main>
  );
}
