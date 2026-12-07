import { cache } from "react";
import { createClient } from "@/lib/supabase/server";
import { getCurrentAuthUser } from "@/lib/auth-user";
import { createAdminClient } from "@/lib/supabase/admin";
import { redirectIfSuspended } from "@/lib/suspension";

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
  const supabase = await createClient();
  const { data } = await supabase
    .from("events")
    .select("*")
    .eq("organization_id", organizationId)
    .is("deleted_at", null)
    .order("starts_at", { ascending: false });

  return data ?? [];
}

/**
 * Czy zalogowany użytkownik (Supabase Auth) jest właścicielem organizacji
 * tego eventu. Używane przez tryb podglądu strony publicznej — wchodzi w grę
 * tylko przy jawnym ?preview=1. Zwykli odwiedzający nie są zalogowani, więc
 * getUser() zwróci null i funkcja szybko odda false.
 */
export async function isCurrentUserEventOwner(
  event: Pick<Event, "organization_id">,
): Promise<boolean> {
  // Użytkownik (serwer Auth) i organizacja równolegle; właściciela porównujemy jawnie
  // (RLS i tak pokazuje organizację tylko jej właścicielowi).
  const supabase = await createClient();
  const [user, { data }] = await Promise.all([
    getCurrentAuthUser(),
    supabase.from("organizations").select("id, owner_user_id").eq("id", event.organization_id).maybeSingle(),
  ]);

  if (!user || !data) {
    return false;
  }
  return data.owner_user_id === user.id;
}

/**
 * Event zalogowanego organizatora. UWAGA: sama polityka RLS na events NIE wystarcza —
 * „public can view published events” obejmuje też rolę authenticated, więc zapytanie
 * po id zwróciłoby cudzy opublikowany event. Dlatego jawnie sprawdzamy właściciela
 * organizacji (wywołujący dalej czytają/zapisują service_role po tym sprawdzeniu).
 */
export const getOwnEvent = cache(async function (eventId: string): Promise<Event | null> {
  // Zawieszone konto (panel operatora) — brak dostępu do danych organizatora.
  // Zawieszenie, użytkownik i wydarzenie równolegle (wcześniej trzy zapytania jedno po drugim).
  const supabase = await createClient();
  const [, , { data, error }] = await Promise.all([
    redirectIfSuspended(),
    getCurrentAuthUser(),
    supabase.from("events").select("*").eq("id", eventId).is("deleted_at", null).maybeSingle(),
  ]);

  if (error || !data) {
    return null;
  }

  if (!(await isCurrentUserEventOwner(data))) {
    return null;
  }

  return data;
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

  if (error) {
    return null;
  }

  return data;
});
