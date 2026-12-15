// Strona sesji na żywo — odczyty z krótkim cache współdzielonym przez całą salę.
//
// Odświeżanie co ok. 10 s idzie przez trasę /e/{slug}/agenda/{sessionId}/state, a nie przez
// router.refresh() całej strony (layout, metadane, ok. 16 zapytań na telefon). Dane wspólne dla
// wszystkich (pytania, liczniki głosów, wyniki ankiety) czytamy raz na kilka sekund dla całej sali,
// a świeżo tylko to, co dotyczy uczestnika (jego głosy i odpowiedź w ankiecie).
//
// Cache: unstable_cache (Data Cache Vercela, współdzielony między instancjami funkcji). Projekt nie
// ma włączonego cacheComponents, więc „use cache” nie działa. Błędy odczytu zawsze rzucamy:
// unstable_cache nie zapamiętuje wyjątków, więc chwilowa awaria bazy nie utrwali pustych danych.
import { unstable_cache } from "next/cache";
import { createAdminClient } from "@/lib/supabase/admin";
import { hasFeature } from "@/lib/entitlements";
import { readSessionSharedState } from "@/lib/engagement";
import type { EventStatus } from "@/lib/engagement-core";

/** Jak długo sala dzieli jeden odczyt pytań i ankiety. Własne kliknięcia widać od razu (engagement-live-core). */
export const SHARED_STATE_TTL_S = 5;
/**
 * Jak długo odświeżanie (…/state) korzysta z zapamiętanych danych sesji i wydarzenia.
 * Akcje (zapis) czytają je zawsze świeżo — readSessionAccess() — bo unstable_cache po przerwie
 * oddaje najpierw starą wartość i dopiero w tle ją odnawia.
 */
export const ACCESS_TTL_S = 30;

export const getSessionSharedStateCached = unstable_cache(
  (sessionId: string) => readSessionSharedState(sessionId, { strict: true }),
  ["session-shared-state-v1"],
  { revalidate: SHARED_STATE_TTL_S },
);

/**
 * Wydarzenie i sesja potrzebne do sprawdzenia, czy uczestnik może zadawać pytania i głosować.
 * Wspólne dla wszystkich uczestników: odświeżanie bierze je z cache, akcje czytają świeżo.
 * Tożsamości uczestnika NIE ma tutaj: cookie sprawdza zawsze świeżo getCurrentAttendee().
 */
export type SessionAccess = {
  event: { id: string; organization_id: string; status: EventStatus };
  session: {
    id: string;
    starts_at: string | null;
    questions_enabled: boolean;
    speakers: { id: string; name: string }[];
  };
  liveQa: boolean;
};

type SessionAccessRow = {
  id: string;
  starts_at: string | null;
  questions_enabled: boolean | null;
  session_speakers: { speakers: { id: string; first_name: string | null; last_name: string | null } | null }[] | null;
};

/** null = nie ma takiego wydarzenia lub sesji albo program czeka na premierę. Błąd bazy rzuca. */
export async function readSessionAccess(slug: string, sessionId: string): Promise<SessionAccess | null> {
  const admin = createAdminClient();
  const { data: event, error: eventError } = await admin
    .from("events")
    .select("id, organization_id, status, program_hidden")
    .eq("slug", slug)
    .is("deleted_at", null)
    .maybeSingle();
  if (eventError) throw new Error(`event read failed: ${eventError.code ?? ""}`);
  // Program ukryty do premiery etapu (event-stages.ts) — bez pytań, ankiet i ocen.
  if (!event || event.program_hidden === true) return null;

  const [sessionRes, liveQa] = await Promise.all([
    admin
      .from("sessions")
      .select("id, starts_at, questions_enabled, session_speakers(speakers(id, first_name, last_name))")
      .eq("event_id", event.id)
      .eq("id", sessionId)
      .maybeSingle(),
    hasFeature(event.organization_id, "live_qa"),
  ]);
  if (sessionRes.error) throw new Error(`session read failed: ${sessionRes.error.code ?? ""}`);
  const row = sessionRes.data as SessionAccessRow | null;
  if (!row) return null;

  return {
    event: { id: event.id, organization_id: event.organization_id, status: event.status as EventStatus },
    session: {
      id: row.id,
      starts_at: row.starts_at,
      questions_enabled: row.questions_enabled !== false,
      speakers: (row.session_speakers ?? []).flatMap(({ speakers: sp }) =>
        sp ? [{ id: sp.id, name: [sp.first_name, sp.last_name].filter(Boolean).join(" ") }] : [],
      ),
    },
    liveQa,
  };
}

const NOT_FOUND = "session-access:not-found";

// Wynik „nie ma” (null) nie trafia do cache: po premierze programu albo dodaniu sesji odświeżanie
// nie może przez kolejne pół minuty odpowiadać 404. Rzucamy znacznik i łapiemy go niżej.
const readSessionAccessOrThrow = unstable_cache(
  async (slug: string, sessionId: string) => {
    const access = await readSessionAccess(slug, sessionId);
    if (!access) throw new Error(NOT_FOUND);
    return access;
  },
  ["session-access-v2"],
  { revalidate: ACCESS_TTL_S },
);

/** Dane sesji do odświeżania (…/state): z cache; null = nie ma (bez zapamiętywania). Błąd bazy rzuca. */
export async function getSessionAccessCached(slug: string, sessionId: string): Promise<SessionAccess | null> {
  try {
    return await readSessionAccessOrThrow(slug, sessionId);
  } catch (e) {
    if (e instanceof Error && e.message === NOT_FOUND) return null;
    throw e;
  }
}
