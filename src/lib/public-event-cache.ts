// Publiczne dane wydarzenia (identyczne dla każdego gościa) we wspólnym cache.
//
// Strona wydarzenia, agenda, sesja, prelegenci i partnerzy czytały przy KAŻDYM wyświetleniu ok. 13–17
// zapytań o te same dane (wiersz wydarzenia, sesje, prelegenci, partnerzy, sekcje, domena). Przy kilkuset
// osobach naraz baza się zapychała. Tu te dane czytamy raz na PUBLIC_EVENT_TTL_S dla wszystkich.
//
// Cache: unstable_cache (Data Cache Vercela, wspólny dla instancji funkcji; projekt nie ma cacheComponents,
// więc „use cache” nie działa). Edycja organizatora czyści cache od razu (invalidatePublicEvent /
// invalidatePublicOrg z public-event-tags.ts w akcjach), a TTL pokrywa zmiany spoza aplikacji (SQL Editor, skrypty).
//
// Zasady:
// - Czytamy surowe wiersze; wszystko zależne od czasu (okna sprzedaży, „trwa teraz”) liczy strona po odczycie.
// - Dostępność biletów (zmienia się z każdym zamówieniem) i dane uczestnika NIE są tutaj — zawsze świeże.
// - Błąd odczytu rzucamy: unstable_cache nie zapamiętuje wyjątków, więc chwilowa awaria bazy nie utrwali
//   pustej listy sesji ani fałszywego „nie ma wydarzenia”. Wołający wraca wtedy do zwykłego odczytu.
// - „Nie ma wydarzenia o tym adresie” nie trafia do cache (nowe wydarzenie albo zmiana adresu działa od razu).
// - Akcje (zapisy) i strony rejestracji/zakupu czytają dalej świeżo — cache służy tylko do wyświetlania.
// - Zmiany spoza aplikacji (SQL Editor, skrypty) widać po TTL; cache działa jak stale-while-revalidate, więc
//   pierwsza wizyta po dłuższej przerwie dostaje jeszcze stary wpis, a odświeża go w tle. Aplikacja usuwa
//   wydarzenia „miękko” (nowy adres przy usunięciu), więc adres → id zawsze wskazuje właściwy wiersz.
import { cache } from "react";
import { unstable_cache } from "next/cache";
import { createAdminClient } from "@/lib/supabase/admin";
import { throwIfDbError } from "@/lib/db-errors";
import type { Event } from "@/lib/events";
import { getEventSessionById, getEventSessionsForParticipant, mapSessionRows, SESSION_SELECT, type Session } from "@/lib/sessions";
import { getEventSpeakersForParticipant, type Speaker } from "@/lib/speakers";
import { getEventPartnersForParticipant, type Partner } from "@/lib/partners";
import { getEventSections, type EventSection } from "@/lib/event-sections";
import { getEventContentSectionsForPreview, type EventContentSection } from "@/lib/event-content";
import { eventUsesTickets } from "@/lib/tickets";
import { getActiveCustomDomain } from "@/lib/custom-domain";
import { getEntitlements, readEntitlementsStrict } from "@/lib/entitlements";
import { eventTag, orgTag } from "@/lib/public-event-tags";
import { getPlatformBrandingSetting } from "@/lib/platform-branding";
import { isPlatformBrandingHidden } from "@/lib/platform-branding-core";

/** Jak długo goście dzielą jeden odczyt, jeśli nikt nie wyczyścił cache edycją. */
export const PUBLIC_EVENT_TTL_S = 60;


class NotFound extends Error {}
class StaleId extends Error {}

function fail(what: string, error: { code?: string } | null): never {
  throw new Error(`[public-cache] ${what} read failed: ${error?.code ?? ""}`);
}

// ── Wiersz wydarzenia po adresie ───────────────────────────────────────────
//
// Dwa poziomy: adres → id (rzadko się zmienia) i wiersz po id (tag wydarzenia, czyszczony każdą edycją).
// Dzięki temu edycja czyści cache samym id, bez szukania adresów. Po zmianie adresu albo usunięciu
// wydarzenia stary wpis „adres → id” prowadzi do wiersza z innym adresem — wtedy czytamy świeżo.

async function readEventIdBySlug(slug: string): Promise<string> {
  const { data, error } = await createAdminClient()
    .from("events")
    .select("id")
    .eq("slug", slug)
    .is("deleted_at", null)
    .maybeSingle();
  if (error) fail("event", error);
  if (!data) throw new NotFound();
  return data.id as string;
}

async function readEventById(eventId: string): Promise<Event> {
  const { data, error } = await createAdminClient().from("events").select("*").eq("id", eventId).maybeSingle();
  if (error) fail("event", error);
  if (!data) throw new NotFound();
  return data as Event;
}

async function readEventBySlugFresh(slug: string): Promise<Event | null> {
  const { data, error } = await createAdminClient()
    .from("events")
    .select("*")
    .eq("slug", slug)
    .is("deleted_at", null)
    .maybeSingle();
  // Baza nie odpowiada → TransientDbError (ekran „Spróbuj ponownie”), nie fałszywe 404.
  throwIfDbError("event by slug", error);
  return (data as Event | null) ?? null;
}

async function cachedEventBySlug(slug: string): Promise<Event> {
  const eventId = await unstable_cache(() => readEventIdBySlug(slug), ["public-event-id-v1", slug], {
    revalidate: PUBLIC_EVENT_TTL_S,
  })();
  try {
    return await unstable_cache(() => readEventById(eventId), ["public-event-row-v1", eventId], {
      tags: [eventTag(eventId)],
      revalidate: PUBLIC_EVENT_TTL_S,
    })();
  } catch (e) {
    // Zapamiętane id już nie istnieje — to nie „brak wydarzenia o tym adresie”: niech zdecyduje świeży odczyt.
    if (e instanceof NotFound) throw new StaleId();
    throw e;
  }
}

/**
 * Wydarzenie po adresie do WYŚWIETLENIA strony (layout, strona główna, agenda, sesja, prelegenci,
 * partnerzy, beacon odwiedzin). null = nie ma takiego wydarzenia. Gdy baza nie odpowiada (cache i świeży
 * odczyt zawiodły), rzuca TransientDbError. Akcje i rejestracja czytają świeżo (getEventBySlugForRegistration).
 */
export const getPublicEventBySlug = cache(async (slug: string): Promise<Event | null> => {
  try {
    const event = await cachedEventBySlug(slug);
    if (event.slug === slug && !(event as Event & { deleted_at?: string | null }).deleted_at) return event;
  } catch (e) {
    if (e instanceof NotFound) return null;
  }
  // Wpis z innym adresem (zmiana adresu, usunięcie) albo błąd cache — świeży odczyt.
  return readEventBySlugFresh(slug);
});

// ── Dane wydarzenia (po id) ────────────────────────────────────────────────

/**
 * Odczyt danych wydarzenia przez wspólny cache; przy błędzie (np. pierwszy odczyt w trakcie awarii
 * bazy) — zwykła funkcja z lib (dotychczasowe zachowanie, zwykle pusta lista).
 */
function perEvent<T>(name: string, strict: (eventId: string) => Promise<T>, fallback: (eventId: string) => Promise<T>) {
  return cache(async (eventId: string): Promise<T> => {
    try {
      return await unstable_cache(() => strict(eventId), [`public-${name}-v1`, eventId], {
        tags: [eventTag(eventId)],
        revalidate: PUBLIC_EVENT_TTL_S,
      })();
    } catch {
      return fallback(eventId);
    }
  });
}

async function readSessions(eventId: string): Promise<Session[]> {
  const { data, error } = await createAdminClient()
    .from("sessions")
    .select(SESSION_SELECT)
    .eq("event_id", eventId)
    .order("starts_at", { ascending: true });
  if (error) fail("sessions", error);
  return mapSessionRows(data);
}

async function readRows<T>(what: string, table: string, eventId: string, order: string): Promise<T[]> {
  const { data, error } = await createAdminClient()
    .from(table)
    .select("*")
    .eq("event_id", eventId)
    .order(order, { ascending: true });
  if (error) fail(what, error);
  return (data ?? []) as T[];
}

async function readUsesTickets(eventId: string): Promise<boolean> {
  const { count, error } = await createAdminClient()
    .from("ticket_types")
    .select("id", { count: "exact", head: true })
    .eq("event_id", eventId)
    .eq("enabled", true);
  if (error) fail("ticket_types", error);
  return (count ?? 0) > 0;
}

async function readActiveCustomDomain(eventId: string): Promise<string | null> {
  const { data, error } = await createAdminClient()
    .from("event_custom_domains")
    .select("domain, verified_at")
    .eq("event_id", eventId)
    .maybeSingle();
  if (error) fail("event_custom_domains", error);
  return data?.verified_at ? (data.domain as string) : null;
}

/** Sesje z prelegentami (jak getEventSessionsForParticipant). */
export const getPublicSessions = perEvent("sessions", readSessions, getEventSessionsForParticipant,
);

/**
 * Jedna sesja wydarzenia z listy w cache (jak getEventSessionById). Sesji nie ma na liście (np. dodana przed
 * chwilą poza aplikacją, a link z kodu QR już krąży) — sprawdzamy świeżo, zamiast od razu dawać 404.
 */
export async function getPublicSessionById(eventId: string, sessionId: string): Promise<Session | null> {
  const cached = (await getPublicSessions(eventId)).find((s) => s.id === sessionId);
  return cached ?? getEventSessionById(eventId, sessionId);
}

export const getPublicSpeakers = perEvent<Speaker[]>(
  "speakers",
  (id) => readRows("speakers", "speakers", id, "last_name"),
  getEventSpeakersForParticipant,
);

export const getPublicPartners = perEvent<Partner[]>(
  "partners",
  (id) => readRows("partners", "partners", id, "name"),
  getEventPartnersForParticipant,
);

export const getPublicEventSections = perEvent<EventSection[]>(
  "event-sections",
  (id) => readRows("event_sections", "event_sections", id, "position"),
  getEventSections,
);

export const getPublicContentSections = perEvent<EventContentSection[]>(
  "content-sections",
  (id) => readRows("event_content_sections", "event_content_sections", id, "position"),
  getEventContentSectionsForPreview,
);

export const getPublicUsesTickets = perEvent("uses-tickets", readUsesTickets, eventUsesTickets,
);

export const getPublicActiveCustomDomain = perEvent("custom-domain", readActiveCustomDomain, getActiveCustomDomain,
);

// ── Organizacja ────────────────────────────────────────────────────────────

export type PublicOrgFlags = { hidePlatformBranding: boolean; ticketsPaid: boolean };

function orgFlags(setting: boolean, entitlements: { features: { white_label: boolean; tickets_paid: boolean } }): PublicOrgFlags {
  return {
    hidePlatformBranding: isPlatformBrandingHidden(setting, entitlements.features.white_label),
    ticketsPaid: entitlements.features.tickets_paid,
  };
}

/** Do cache: każdy błąd odczytu rzuca (nie zapamiętujemy wartości awaryjnych). */
async function readOrgFlagsStrict(organizationId: string): Promise<PublicOrgFlags> {
  const [org, entitlements] = await Promise.all([
    createAdminClient().from("organizations").select("hide_platform_branding").eq("id", organizationId).maybeSingle(),
    readEntitlementsStrict(organizationId),
  ]);
  if (org.error) fail("organizations", org.error);
  return orgFlags(org.data?.hide_platform_branding === true, entitlements);
}

/** Poza cache (po błędzie): dotychczasowe zachowanie z wartościami awaryjnymi, tylko dla tego żądania. */
async function readOrgFlagsLenient(organizationId: string): Promise<PublicOrgFlags> {
  const [setting, entitlements] = await Promise.all([
    getPlatformBrandingSetting(organizationId),
    getEntitlements(organizationId),
  ]);
  return orgFlags(setting, entitlements);
}

/** Oznaczenia Eventro i płatne bilety organizacji — do wyświetlenia stron wydarzenia. */
export const getPublicOrgFlags = cache(async (organizationId: string): Promise<PublicOrgFlags> => {
  try {
    return await unstable_cache(() => readOrgFlagsStrict(organizationId), ["public-org-flags-v1", organizationId], {
      tags: [orgTag(organizationId)],
      revalidate: PUBLIC_EVENT_TTL_S,
    })();
  } catch {
    return readOrgFlagsLenient(organizationId);
  }
});
