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
// - Dane uczestnika NIE są tutaj — zawsze świeże. Dostępność biletów (zmienia się z każdym zamówieniem)
//   ma osobny, krótki TTL (PUBLIC_TICKET_AVAILABILITY_TTL_S) i zakupy go NIE czyszczą (przy setkach zakupów
//   naraz byłaby to lawina odświeżeń). Strona może więc pokazać wolne miejsce najwyżej 2 × TTL (20 s)
//   po wyprzedaniu — starszy wpis (np. po dłuższej ciszy) jest pomijany na rzecz świeżego odczytu.
//   Kasa i tak sprawdza pulę atomowo (try_reserve_ticket_quantity), a strona kasy czyta świeżo.
// - Błąd odczytu rzucamy: unstable_cache nie zapamiętuje wyjątków, więc chwilowa awaria bazy nie utrwali
//   pustej listy sesji ani fałszywego „nie ma wydarzenia”. Wołający wraca wtedy do zwykłego odczytu.
// - „Nie ma wydarzenia o tym adresie” nie trafia do cache (nowe wydarzenie albo zmiana adresu działa od razu).
// - Akcje (zapisy) i strony rejestracji/zakupu czytają dalej świeżo — cache służy tylko do wyświetlania.
// - Zmiany spoza aplikacji (SQL Editor, skrypty) widać po TTL; cache działa jak stale-while-revalidate, więc
//   pierwsza wizyta po dłuższej przerwie dostaje jeszcze stary wpis, a odświeża go w tle (poza dostępnością
//   biletów — tam wpis starszy niż 2 × TTL zastępuje świeży odczyt). Aplikacja usuwa
//   wydarzenia „miękko” (nowy adres przy usunięciu), więc adres → id zawsze wskazuje właściwy wiersz.
import { cache } from "react";
import { unstable_cache } from "next/cache";
import { createAdminClient } from "@/lib/supabase/admin";
import { throwIfDbError } from "@/lib/db-errors";
import type { Event } from "@/lib/events";
import {
  getEventSessionById,
  getEventSessionsForParticipant,
  mapSessionRows,
  PUBLIC_SESSION_SELECT,
  type Session,
} from "@/lib/sessions";
import { getEventSpeakersForParticipant, type Speaker } from "@/lib/speakers";
import { getEventPartnersForParticipant, type Partner } from "@/lib/partners";
import { getEventSections, type EventSection } from "@/lib/event-sections";
import { getEventContentSectionsForPreview, type EventContentSection } from "@/lib/event-content";
import {
  eventUsesTickets,
  filterTicketTypesOnSale,
  readEnabledTicketTypes,
  type TicketType,
} from "@/lib/tickets";
import { getActiveCustomDomain } from "@/lib/custom-domain";
import { getEntitlements, readEntitlementsStrict } from "@/lib/entitlements";
import { eventTag, orgTag } from "@/lib/public-event-tags";
import { getPlatformBrandingSetting } from "@/lib/platform-branding";
import { isPlatformBrandingHidden } from "@/lib/platform-branding-core";
import { hasActiveMixerForAttendee, VISIBLE_MIXER_STATUSES } from "@/lib/mixer/participant";

/** Jak długo goście dzielą jeden odczyt, jeśli nikt nie wyczyścił cache edycją. */
export const PUBLIC_EVENT_TTL_S = 60;

/** Dostępność biletów na stronie wydarzenia: jeden odczyt na tyle sekund (zakupy nie czyszczą cache). */
export const PUBLIC_TICKET_AVAILABILITY_TTL_S = 10;

// ── Adres → id w pamięci instancji ─────────────────────────────────────────
//
// Każde wyświetlenie strony wydarzenia robiło dwa kolejne odczyty z Data Cache (adres → id, potem
// wiersz). Samo id po adresie trzymamy dodatkowo krótko w pamięci procesu. Wiersza NIE trzymamy:
// updateTag/revalidateTag nie czyszczą pamięci procesu, a edycje organizatora mają być widoczne od razu.
// Nieaktualne id jest nieszkodliwe: wiersz po id sprawdza adres i usunięcie (niezgodność → świeży odczyt).

const SLUG_ID_MEMO_TTL_MS = 10_000;
const SLUG_ID_MEMO_MAX = 1000;
const slugIdMemo = new Map<string, { id: string; until: number }>();

function memoEventId(slug: string): string | null {
  const hit = slugIdMemo.get(slug);
  if (!hit) return null;
  if (hit.until <= Date.now()) {
    slugIdMemo.delete(slug);
    return null;
  }
  return hit.id;
}

function rememberEventId(slug: string, id: string): void {
  slugIdMemo.delete(slug);
  // Ograniczony rozmiar: najstarszy wpis (pierwszy w kolejności wstawienia) wypada.
  if (slugIdMemo.size >= SLUG_ID_MEMO_MAX) {
    const oldest = slugIdMemo.keys().next().value;
    if (oldest !== undefined) slugIdMemo.delete(oldest);
  }
  slugIdMemo.set(slug, { id, until: Date.now() + SLUG_ID_MEMO_TTL_MS });
}

/** Tylko do testów: czyści pamięć adres → id. */
export function resetPublicEventMemoForTests(): void {
  slugIdMemo.clear();
}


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
  let eventId = memoEventId(slug);
  if (!eventId) {
    eventId = await unstable_cache(() => readEventIdBySlug(slug), ["public-event-id-v1", slug], {
      revalidate: PUBLIC_EVENT_TTL_S,
    })();
    rememberEventId(slug, eventId);
  }
  const id = eventId;
  try {
    return await unstable_cache(() => readEventById(id), ["public-event-row-v1", id], {
      tags: [eventTag(id)],
      revalidate: PUBLIC_EVENT_TTL_S,
    })();
  } catch (e) {
    // Zapamiętane id już nie istnieje — to nie „brak wydarzenia o tym adresie”: niech zdecyduje świeży odczyt.
    if (e instanceof NotFound) {
      slugIdMemo.delete(slug);
      throw new StaleId();
    }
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
    // Adres zmieniony albo wydarzenie usunięte — id z pamięci już do niego nie prowadzi.
    slugIdMemo.delete(slug);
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
function perEvent<T>(
  name: string,
  strict: (eventId: string) => Promise<T>,
  fallback: (eventId: string) => Promise<T>,
  /** Podbić przy zmianie kształtu wartości — stare wpisy w Data Cache nie zostaną odczytane. */
  version = 1,
  /** Czas życia wpisu w sekundach (domyślnie PUBLIC_EVENT_TTL_S). */
  revalidate = PUBLIC_EVENT_TTL_S,
) {
  return cache(async (eventId: string): Promise<T> => {
    try {
      return await unstable_cache(() => strict(eventId), [`public-${name}-v${version}`, eventId], {
        tags: [eventTag(eventId)],
        revalidate,
      })();
    } catch {
      return fallback(eventId);
    }
  });
}

async function readSessions(eventId: string): Promise<Session[]> {
  const { data, error } = await createAdminClient()
    .from("sessions")
    .select(PUBLIC_SESSION_SELECT)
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

/**
 * Sesje z prelegentami (jak getEventSessionsForParticipant), ale prelegent tylko z kolumnami
 * PUBLIC_SESSION_SPEAKER_COLUMNS (bez bio i reszty wiersza) — mniejszy wpis w cache, parsowany przy
 * każdym wyświetleniu agendy, sesji i strony wydarzenia. Pełne dane prelegentów: getPublicSpeakers.
 * v2: zmiana kształtu wpisu (prelegent bez bio).
 */
export const getPublicSessions = perEvent("sessions", readSessions, getEventSessionsForParticipant, 2);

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

// ── Dostępność biletów ─────────────────────────────────────────────────────
//
// Włączone typy biletów z effective_sold (get_public_ticket_availability; przed migracją — stare RPC).
// W cache surowe wiersze; okno sprzedaży liczymy po odczycie (zależy od czasu). Ścisły odczyt rzuca przy
// błędzie (wyjątek nie trafia do cache), wtedy świeży odczyt — a jego błąd idzie do strony (TransientDbError).
// Edycje organizatora czyszczą tag wydarzenia (invalidatePublicEvent w akcjach biletów).
//
// unstable_cache działa jak stale-while-revalidate: po dłuższej ciszy pierwsza wizyta dostaje stary wpis
// (odświeżany w tle) — przy dostępności mogłoby to być „wolne miejsca” sprzed godzin. Dlatego wpis niesie
// fetchedAt, a wpis starszy niż PUBLIC_TICKET_AVAILABILITY_MAX_AGE_MS jest pomijany na rzecz świeżego
// odczytu (ten sam odczyt co w cache). Wpis w cache odświeża się w tle jak dotąd.
// v2: zmiana kształtu wpisu ({ fetchedAt, rows } zamiast samych wierszy).

/** Najstarszy wpis dostępności, który strona jeszcze pokaże (2 × TTL). */
const PUBLIC_TICKET_AVAILABILITY_MAX_AGE_MS = 2 * PUBLIC_TICKET_AVAILABILITY_TTL_S * 1000;

type TicketAvailabilityEntry = { fetchedAt: number; rows: TicketType[] };

async function readTicketAvailabilityEntry(eventId: string): Promise<TicketAvailabilityEntry> {
  const rows = await readEnabledTicketTypes(eventId);
  return { fetchedAt: Date.now(), rows };
}

const getPublicTicketTypeRows = cache(async (eventId: string): Promise<TicketType[]> => {
  let stale: TicketType[] | null = null;
  try {
    const entry = await unstable_cache(
      () => readTicketAvailabilityEntry(eventId),
      ["public-ticket-availability-v2", eventId],
      { tags: [eventTag(eventId)], revalidate: PUBLIC_TICKET_AVAILABILITY_TTL_S },
    )();
    if (
      entry &&
      Array.isArray(entry.rows) &&
      typeof entry.fetchedAt === "number" &&
      Date.now() - entry.fetchedAt <= PUBLIC_TICKET_AVAILABILITY_MAX_AGE_MS
    ) {
      return entry.rows;
    }
    if (entry && Array.isArray(entry.rows)) stale = entry.rows;
  } catch {
    // Błąd ścisłego odczytu (nie trafia do cache) — świeży odczyt niżej.
  }
  try {
    return await readEnabledTicketTypes(eventId);
  } catch (e) {
    // Baza nie odpowiada: lepiej pokazać starszą dostępność niż ekran błędu (kasa i tak sprawdza
    // pulę na bieżąco). Bez starego wpisu błąd idzie do strony jak dotąd.
    if (stale) return stale;
    throw e;
  }
});

/**
 * Typy biletów w sprzedaży do WYŚWIETLENIA strony wydarzenia (wspólny odczyt na
 * PUBLIC_TICKET_AVAILABILITY_TTL_S, wpis nie starszy niż 2 × TTL). Kasa i akcje czytają świeżo
 * (getPublicTicketTypes z lib/tickets).
 */
export async function getPublicTicketTypesCached(eventId: string, now: Date = new Date()): Promise<TicketType[]> {
  return filterTicketTypesOnSale(await getPublicTicketTypeRows(eventId), now);
}

// ── Liczniki i flagi panelu uczestnika ─────────────────────────────────────
//
// Te same dla wszystkich uczestników wydarzenia, a panel czytał je przy każdym wyświetleniu.
// Czyszczenie: akcje nagród, mixera, wejść i ustawień galerii wołają invalidatePublicEvent.

async function readRewardCount(eventId: string): Promise<number> {
  const { count, error } = await createAdminClient()
    .from("rewards")
    .select("id", { count: "exact", head: true })
    .eq("event_id", eventId);
  if (error) fail("rewards", error);
  return count ?? 0;
}

/** Poza cache (po błędzie): jak dotąd — błąd odczytu = brak kafelka „Nagrody”. */
async function readRewardCountLenient(eventId: string): Promise<number> {
  const { count, error } = await createAdminClient()
    .from("rewards")
    .select("id", { count: "exact", head: true })
    .eq("event_id", eventId);
  if (error) console.error(`[public-cache] rewards read failed: ${error.code ?? ""}`);
  return count ?? 0;
}

/** Liczba nagród wydarzenia (kafelek „Nagrody” w panelu uczestnika). */
export const getPublicRewardCount = perEvent("rewards-count", readRewardCount, readRewardCountLenient);

export type PublicEventFlags = {
  /** Wydarzenie ma mixer w statusie widocznym dla uczestnika (VISIBLE_MIXER_STATUSES). */
  hasVisibleMixer: boolean;
  /** Wydarzenie ma dodatkowe wejścia (event_access_levels). */
  hasAccessLevels: boolean;
};

async function readEventFlags(eventId: string): Promise<PublicEventFlags> {
  const db = createAdminClient();
  const [mixers, levels] = await Promise.all([
    db.from("mixers").select("id").eq("event_id", eventId).in("status", [...VISIBLE_MIXER_STATUSES]).limit(1),
    db.from("event_access_levels").select("id").eq("event_id", eventId).limit(1),
  ]);
  if (mixers.error) fail("mixers", mixers.error);
  if (levels.error) fail("event_access_levels", levels.error);
  return {
    hasVisibleMixer: (mixers.data ?? []).length > 0,
    hasAccessLevels: (levels.data ?? []).length > 0,
  };
}

/**
 * Czy w ogóle pytać o mixer i wejścia uczestnika. false = na pewno nic do pokazania, więc strona
 * pomija zapytanie per uczestnik (większość wydarzeń). Status mixera zmieniają akcje organizatora
 * (czyszczą tag); zmiany spoza aplikacji widać najpóźniej po PUBLIC_EVENT_TTL_S.
 * Błąd odczytu → true dla obu (bez skrótu: dotychczasowe zapytania per uczestnik).
 */
export const getPublicEventFlags = perEvent<PublicEventFlags>("event-flags", readEventFlags, async () => ({
  hasVisibleMixer: true,
  hasAccessLevels: true,
}));

/**
 * Kafelek „Mój mixer” (layout i strona główna): hasActiveMixerForAttendee tylko wtedy, gdy wydarzenie
 * w ogóle ma widoczny mixer. eventId = attendee.event_id (uczestnik z getCurrentAttendee(slug) należy
 * do wydarzenia z adresu), więc sprawdzenie startuje bez czekania na wiersz wydarzenia.
 */
export async function attendeeHasVisibleMixer(eventId: string, attendeeId: string): Promise<boolean> {
  const flags = await getPublicEventFlags(eventId);
  return flags.hasVisibleMixer ? hasActiveMixerForAttendee(attendeeId) : false;
}

/** Ustawienia galerii potrzebne do decyzji o pozycji „Zdjęcia” w menu (null = brak wiersza). */
export type PublicGallerySettings = { enabled: boolean; published_at: string | null } | null;

async function readGallerySettings(eventId: string): Promise<PublicGallerySettings> {
  const { data, error } = await createAdminClient()
    .from("event_gallery_settings")
    .select("enabled, published_at")
    .eq("event_id", eventId)
    .maybeSingle();
  if (error) fail("event_gallery_settings", error);
  return (data as PublicGallerySettings) ?? null;
}

/** Poza cache (po błędzie): świeży odczyt; błąd bazy → TransientDbError (≠ „galeria wyłączona”). */
async function readGallerySettingsFresh(eventId: string): Promise<PublicGallerySettings> {
  const { data, error } = await createAdminClient()
    .from("event_gallery_settings")
    .select("enabled, published_at")
    .eq("event_id", eventId)
    .maybeSingle();
  throwIfDbError("gallery settings", error);
  return (data as PublicGallerySettings) ?? null;
}

/**
 * Tylko do pozycji „Zdjęcia” w menu (canSeeGallery). Dostęp do zdjęć i akcje galerii czytają
 * ustawienia świeżo (resolveParticipantGallery).
 */
export const getPublicGallerySettings = perEvent("gallery-settings", readGallerySettings, readGallerySettingsFresh);

// ── Organizacja ────────────────────────────────────────────────────────────

export type PublicOrgFlags = {
  hidePlatformBranding: boolean;
  ticketsPaid: boolean;
  /** Funkcja event_photos w planie (pozycja „Zdjęcia” w menu uczestnika). */
  eventPhotos: boolean;
};

function orgFlags(
  setting: boolean,
  entitlements: { features: { white_label: boolean; tickets_paid: boolean; event_photos: boolean } },
): PublicOrgFlags {
  return {
    hidePlatformBranding: isPlatformBrandingHidden(setting, entitlements.features.white_label),
    ticketsPaid: entitlements.features.tickets_paid,
    eventPhotos: entitlements.features.event_photos,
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

/**
 * Oznaczenia Eventro, płatne bilety i galeria w planie organizacji — do wyświetlenia stron wydarzenia.
 * v2: doszło eventPhotos (stary wpis bez pola dałby fałszywe „brak galerii”).
 */
export const getPublicOrgFlags = cache(async (organizationId: string): Promise<PublicOrgFlags> => {
  try {
    return await unstable_cache(() => readOrgFlagsStrict(organizationId), ["public-org-flags-v2", organizationId], {
      tags: [orgTag(organizationId)],
      revalidate: PUBLIC_EVENT_TTL_S,
    })();
  } catch {
    return readOrgFlagsLenient(organizationId);
  }
});
