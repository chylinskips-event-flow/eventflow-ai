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
import { revalidateTag, unstable_cache, updateTag } from "next/cache";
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
 * Czy wpis cache sali jest dość świeży do pełnego renderu strony (najwyżej 2 × LIVE_TTL_S).
 * unstable_cache po ciszy oddaje stary wpis i odświeża go w tle — taki wpis pomijamy.
 */
export function isSessionLiveFresh(asOf: string, now: number = Date.now()): boolean {
  const age = now - Date.parse(asOf);
  return Number.isFinite(age) && age <= 2 * LIVE_TTL_S * 1000;
}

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

/** Tag wpisu sali w Data Cache — askQuestion wygasza go od razu (autor widzi swoje pytanie po przeładowaniu). */
export const sessionLiveTag = (sessionId: string) => `session-live:${sessionId.toLowerCase()}`;

// v2: wspólny stan bez pytań ukrytych, z ich liczbą na autora (hiddenByAuthor).
// v3: dostęp z końcem sesji (ends_at) do rytmu odświeżania w migawce …/state — stare wpisy pomijamy.
function readSessionLiveCached(slug: string, sessionId: string): Promise<SessionLive> {
  return unstable_cache(() => readSessionLive(slug, sessionId), ["session-live-v3", slug, sessionId], {
    tags: [sessionLiveTag(sessionId)],
    revalidate: LIVE_TTL_S,
  })();
}

/**
 * Odczyty w toku na tej instancji: równoczesne żądania tej samej sesji (cała sala odświeża naraz, a po
 * wygaśnięciu wpisu każde z nich uruchomiłoby pełny odczyt z bazy) czekają na JEDNO wspólne wywołanie.
 * Wpis znika po zakończeniu (także błędem) — nic nie zostaje w pamięci dłużej niż sam odczyt.
 * Wynik jest wspólny dla wielu żądań: wywołujący go nie modyfikują.
 */
const inflight = new Map<string, Promise<SessionLive>>();
// Id sesji małymi literami: adres może mieć wielkie (UUID bez względu na wielkość liter), a tag i wpis muszą być te same.
const inflightKey = (slug: string, sessionId: string) => `${sessionId.toLowerCase()}|${slug}`;

/** Wspólny stan sali z krótkiego cache (dostęp + pytania + ankieta). Błąd bazy rzuca (nic nie trafia do cache). */
export function getSessionLiveCached(slug: string, rawSessionId: string): Promise<SessionLive> {
  const sessionId = rawSessionId.toLowerCase();
  const key = inflightKey(slug, sessionId);
  const pending = inflight.get(key);
  if (pending) return pending;
  const p = readSessionLiveCached(slug, sessionId).finally(() => {
    if (inflight.get(key) === p) inflight.delete(key);
  });
  inflight.set(key, p);
  return p;
}

/**
 * Po zapisie, który autor musi zobaczyć od razu po przeładowaniu (nowe pytanie): wygasza wpis sali.
 * W akcji serwera updateTag (następny odczyt czeka na świeże dane); poza akcją revalidateTag z
 * natychmiastowym wygaśnięciem. Akcja woła to w after(): wygaszenie tagu wprost w akcji oznacza w Next.js
 * „ścieżka przeliczona” i odpowiedź akcji niesie pełny render strony.
 * Odczyt w toku na tej instancji (sprzed zapisu) przestaje być wspólny.
 * Błąd nie przerywa zapisu. Głosy i odpowiedzi w ankiecie NIE wygaszają (klient pokazuje je sam,
 * a cała sala klika naraz — wpis wygasałby bez przerwy).
 */
export function invalidateSessionLive(sessionId: string): void {
  for (const key of inflight.keys()) {
    if (key.startsWith(`${sessionId.toLowerCase()}|`)) inflight.delete(key);
  }
  const tag = sessionLiveTag(sessionId);
  try {
    updateTag(tag);
  } catch {
    try {
      revalidateTag(tag, { expire: 0 });
    } catch (e) {
      console.error("[engagement] live invalidate failed:", (e as Error)?.name ?? "");
    }
  }
}
