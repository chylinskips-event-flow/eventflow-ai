import { cache } from "react";
import { createAdminClient } from "@/lib/supabase/admin";
import { throwIfDbError } from "@/lib/db-errors";
import { getCurrentMembership } from "@/lib/organizations";
import { hasOrgWideAccess, roleAtLeast, scopeIncludes, type OrgRole } from "@/lib/org-roles";

export type EventStatus =
  | "draft"
  | "published"
  | "live"
  | "completed"
  | "archived";

export type Event = {
  id: string;
  organization_id: string;
  name: string;
  slug: string;
  starts_at: string | null;
  ends_at: string | null;
  timezone: string | null;
  status: EventStatus;
  logo_url: string | null;
  banner_url: string | null;
  primary_color: string | null;
  location: string | null;
  event_type: string | null;
  room_names: string[] | null;
  interest_options: string[] | null;
  registration_open: boolean;
  requires_approval: boolean;
  followup_sent_at: string | null;
  gamification_enabled: boolean;
  lottery_points_per_ticket: number | null;
  reception_token: string | null;
  badge_bg_url: string | null;
  /** Obowiązkowe pola profilu przy rejestracji; brak kolumny przed migracją = undefined. */
  required_attendee_fields?: string[] | null;
  /** Zdjęcie/inicjały na identyfikatorze; brak kolumny przed migracją = undefined. */
  badge_avatar?: string | null;
  /** Styl strony wydarzenia (event-page-style.ts); {} = domyślny. */
  page_style?: Record<string, unknown> | null;
  /** Seria (edycje wydarzenia); brak kolumny przed migracją = undefined. */
  series_id?: string | null;
  /** Własna strona wydarzenia organizatora (poza Eventro) albo null. */
  external_site_url?: string | null;
  /** Goście trafiają na external_site_url zamiast strony w Eventro (external-site.ts); brak kolumny przed migracją = undefined. */
  external_site_redirect?: boolean | null;
  /** Odpowiedzi z kreatora przygotowań (event-setup.ts); {} = brak. */
  setup_profile?: Record<string, unknown> | null;
  /** Premiera etapów (event-stages.ts); brak kolumny przed migracją = undefined = widoczne. */
  program_hidden?: boolean | null;
  program_released_at?: string | null;
  partners_hidden?: boolean | null;
  partners_released_at?: string | null;
  /** Opłata za nieobecność i dane do faktury przy zapisie (no-show-core.ts); brak kolumn przed migracją = undefined = wyłączone. */
  no_show_fee_net?: number | null;
  free_cancel_days?: number | null;
  registration_invoice?: string | null;
  created_at: string;
  updated_at: string;
};

// Domyślna lista zainteresowań w formularzu rejestracji, używana gdy
// organizator nie zdefiniował własnej (events.interest_options === NULL).
export const DEFAULT_INTEREST_OPTIONS = [
  "AI",
  "SaaS",
  "Marketing",
  "Sprzedaż",
  "HR",
  "Finanse",
  "Produkt",
  "Design",
  "Inne",
];

// Parsuje textarea "jedna wartość w linii" z formularza: trim + usunięcie
// pustych + dedup. Wspólne dla sal (room_names) i zainteresowań
// (interest_options) — identyczna logika, jedno źródło prawdy.
export function parseLines(value: FormDataEntryValue | null): string[] {
  if (typeof value !== "string") return [];
  return Array.from(
    new Set(
      value
        .split("\n")
        .map((line) => line.trim())
        .filter((line) => line.length > 0),
    ),
  );
}

export function getRegistrationUnavailableReason(
  event: Pick<Event, "status" | "registration_open">,
): string | null {
  const isPublic = event.status === "published" || event.status === "live";

  if (!isPublic) {
    return "Wydarzenie nie zostało jeszcze opublikowane.";
  }

  if (!event.registration_open) {
    return "Rejestracja na to wydarzenie jest obecnie zamknięta.";
  }

  return null;
}

export async function getOrganizationEvents(
  organizationId: string,
): Promise<Event[]> {
  // Wywołujący podaje organizację zalogowanego (getOwnOrganization) — service_role, bo rola
  // recepcji nie ma dostępu przez RLS, a listę wydarzeń widzi.
  const supabase = createAdminClient();
  const { data } = await supabase
    .from("events")
    .select("*")
    .eq("organization_id", organizationId)
    .is("deleted_at", null)
    .order("starts_at", { ascending: false });

  return data ?? [];
}

/**
 * Czy zalogowany użytkownik ma w organizacji tego eventu co najmniej rolę `minRole`
 * (właściciel albo członek zespołu). Tryb podglądu strony publicznej (?preview=1) i getOwnEvent.
 * Zwykli odwiedzający nie są zalogowani — funkcja szybko odda false.
 */
export async function isCurrentUserEventOwner(
  event: Pick<Event, "organization_id"> & { id?: string },
  minRole: OrgRole = "organizer",
): Promise<boolean> {
  const membership = await getCurrentMembership();
  return Boolean(
    membership &&
      membership.organization.id === event.organization_id &&
      roleAtLeast(membership.role, minRole) &&
      (event.id === undefined || scopeIncludes(membership.eventIds, event.id)),
  );
}

/**
 * Event organizacji zalogowanego użytkownika, o ile ma w niej co najmniej rolę `minRole`
 * (domyślnie organizator; recepcja tylko tam, gdzie wywołujący jawnie poda "reception").
 * UWAGA: sama polityka RLS na events NIE wystarcza — „public can view published events”
 * obejmuje też rolę authenticated, więc zapytanie po id zwróciłoby cudzy opublikowany event.
 * Dlatego jawnie sprawdzamy organizację i rolę (wywołujący dalej czytają/zapisują service_role).
 */
export const getOwnEvent = cache(async function (
  eventId: string,
  minRole: OrgRole = "organizer",
): Promise<Event | null> {
  // Członkostwo (z kontrolą zawieszenia) i wydarzenie równolegle.
  const admin = createAdminClient();
  const [membership, { data, error }] = await Promise.all([
    getCurrentMembership(),
    admin.from("events").select("*").eq("id", eventId).is("deleted_at", null).maybeSingle(),
  ]);

  if (error || !data || !membership) return null;
  if (membership.organization.id !== data.organization_id || !roleAtLeast(membership.role, minRole)) return null;
  // Członek zespołu z dostępem do wybranych wydarzeń.
  if (!scopeIncludes(membership.eventIds, data.id)) return null;
  return data as Event;
});

/**
 * Pobiera event po slug, niezależnie od statusu/registration_open —
 * używa klienta service_role, bo strona rejestracji musi rozróżnić
 * "event nie istnieje" od "event istnieje, ale nie jest dostępny do
 * rejestracji" (RLS dla anon ukrywa nieopublikowane eventy całkowicie,
 * co uniemożliwiłoby to rozróżnienie).
 */
export const getEventBySlugForRegistration = cache(async function (
  slug: string,
): Promise<Event | null> {
  const supabase = createAdminClient();
  const { data, error } = await supabase
    .from("events")
    .select("*")
    .eq("slug", slug)
    .is("deleted_at", null)
    .maybeSingle();

  // Błąd bazy to nie „wydarzenie nie istnieje” (fałszywe 404 w szczycie).
  throwIfDbError("event by slug", error);
  return data;
});

/**
 * Wydarzenie do zmian dotyczących całej organizacji (kolejna edycja, seria, płatności):
 * getOwnEvent + dostęp do wszystkich wydarzeń organizacji.
 */
export async function getOwnEventOrgWide(eventId: string): Promise<Event | null> {
  const [event, membership] = await Promise.all([getOwnEvent(eventId), getCurrentMembership()]);
  if (!event || !membership || !hasOrgWideAccess(membership.role, membership.eventIds)) return null;
  return event;
}
