// Strona sesji na żywo — odczyty z krótkim cache współdzielonym przez całą salę.
//
// Odświeżanie co ok. 10 s idzie przez trasę /e/{slug}/agenda/{sessionId}/state, a nie przez
// router.refresh() całej strony (layout, metadane, ok. 16 zapytań na telefon). Dane wspólne dla
// wszystkich (pytania, liczniki głosów, wyniki ankiety) czytamy raz na kilka sekund dla całej sali,
// a świeżo tylko to, co dotyczy uczestnika (jego głosy i odpowiedź w ankiecie).
//
// Cache: unstable_cache (Data Cache Vercela, współdzielony między instancjami funkcji). Projekt nie
// ma włączonego cacheComponents, więc „use cache” nie działa. Błąd odczytu wydarzenia, sesji albo
// pytań rzucamy: unstable_cache nie zapamiętuje wyjątków (zostaje poprzedni wpis), więc chwilowa
// awaria bazy nie utrwali pustej listy ani fałszywego „nie ma”.
import { unstable_cache } from "next/cache";
import { createAdminClient } from "@/lib/supabase/admin";
import { hasFeature } from "@/lib/entitlements";
import { readSessionSharedState, type SessionSharedState } from "@/lib/engagement";
import type { EventStatus } from "@/lib/engagement-core";

/**
 * Jak długo sala dzieli jeden odczyt sesji (dostęp + pytania + ankieta). Własne kliknięcia uczestnik
 * widzi od razu (engagement-live-core), cudze — przy najbliższym odświeżeniu.
 */
export const LIVE_TTL_S = 5;

/**
 * Wydarzenie i sesja potrzebne do sprawdzenia, czy uczestnik może zadawać pytania i głosować.
 * Wspólne dla wszystkich uczestników: odświeżanie bierze je z cache (razem z pytaniami), akcje czytają świeżo.
 * Tożsamości uczestnika NIE ma tutaj: cookie sprawdza zawsze świeżo getCurrentAttendee().
 */
export type SessionAccess = {
  event: { id: string; organization_id: string; status: EventStatus };
  session: {
    id: string;
    starts_at: string | null;
    /** Koniec sesji — trafia do migawki …/state (rytm odświeżania), więc przesunięcie sesji dociera bez przeładowania. */
    ends_at: string | null;
    questions_enabled: boolean;
    speakers: { id: string; name: string }[];
  };
  liveQa: boolean;
};

type SessionAccessRow = {
  id: string;
  starts_at: string | null;
  ends_at: string | null;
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
      .select("id, starts_at, ends_at, questions_enabled, session_speakers(speakers(id, first_name, last_name))")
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
      ends_at: row.ends_at ?? null,
      questions_enabled: row.questions_enabled !== false,
      speakers: (row.session_speakers ?? []).flatMap(({ speakers: sp }) =>
        sp ? [{ id: sp.id, name: [sp.first_name, sp.last_name].filter(Boolean).join(" ") }] : [],
      ),
    },
    liveQa,
  };
}

/** Wspólny stan sesji do odświeżania; `access` null = nie ma sesji / program ukryty, `shared` null = bez Q&A. */
export type SessionLive = { asOf: string; access: SessionAccess | null; shared: SessionSharedState | null };

/**
 * Dostęp i dane wspólne w JEDNYM wpisie z jedną chwilą odczytu: flagi (pytania włączone, ocena) nie
 * mogą być starsze niż pytania, a „nie ma” jest zwykłą wartością (nie wyjątkiem), więc po ukryciu
 * programu albo usunięciu sesji cache przechodzi na „nie ma” najpóźniej po kilku sekundach.
 * Akcje (zapis) czytają dostęp świeżo — readSessionAccess().
 */
export async function readSessionLive(slug: string, sessionId: string): Promise<SessionLive> {
  const asOf = new Date().toISOString();
  const access = await readSessionAccess(slug, sessionId);
  if (!access || !access.liveQa) return { asOf, access, shared: null };
  return { asOf, access, shared: await readSessionSharedState(sessionId, asOf) };
}

// v2: wspólny stan bez pytań ukrytych, z ich liczbą na autora (hiddenByAuthor).
// v3: dostęp z końcem sesji (ends_at) do rytmu odświeżania w migawce …/state — stare wpisy pomijamy.
export const getSessionLiveCached = unstable_cache(readSessionLive, ["session-live-v3"], { revalidate: LIVE_TTL_S });
