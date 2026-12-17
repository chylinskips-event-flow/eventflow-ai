import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { throwIfDbError } from "@/lib/db-errors";
import type { Speaker } from "@/lib/speakers";

export type SessionSpeakerRole = "speaker" | "moderator";

/**
 * Prelegent przypisany do sesji. CELOWO bez `position` — konsumenci potrzebują
 * tylko kolejności (już zastosowanej: tablica jest posortowana) i roli.
 * Wystawianie position obok posortowanej tablicy = dwa źródła prawdy o
 * kolejności. position żyje w bazie i w zapisie formularza.
 */
export type SessionSpeaker = {
  speaker: Speaker;
  role: SessionSpeakerRole;
};

export type Session = {
  id: string;
  event_id: string;
  title: string;
  description: string | null;
  track: string | null;
  room: string | null;
  starts_at: string | null;
  ends_at: string | null;
  /** Pytania z sali do tej sesji (organizator może je wyłączyć); brak = włączone. */
  questions_enabled?: boolean;
  speakers: SessionSpeaker[];
  created_at: string;
  updated_at: string;
};

// Jeden round-trip: join robi Postgres na indeksach zamiast JS.
// Jawna lista kolumn sesji (nie "*"): obiekty Session trafiają do komponentów klienckich,
// a tabela ma kolumny-sekrety (qa_present_token — dostęp do rzutnika Q&A), które nie mogą
// znaleźć się w danych strony uczestnika ani panelu moderatora.
export const SESSION_COLUMNS = "id, event_id, title, description, track, room, starts_at, ends_at, questions_enabled, created_at, updated_at";
export const SESSION_SELECT = `${SESSION_COLUMNS}, session_speakers(role, position, speakers(*))`;

/**
 * Kolumny prelegenta w publicznym cache sesji (public-event-cache.ts, getPublicSessions): tylko to, co
 * pokazują agenda, strona sesji, „Teraz trwa” i strona wydarzenia. Bez bio i reszty wiersza — wpis w cache
 * jest parsowany przy każdym wyświetleniu. W tych sesjach speaker ma TYLKO te pola (pozostałe pola typu
 * Speaker są undefined); pełne dane prelegentów: getPublicSpeakers / getEventSpeakersForParticipant.
 * Dodając tu kolumnę, podbij wersję klucza getPublicSessions.
 */
export const PUBLIC_SESSION_SPEAKER_COLUMNS = "id, first_name, last_name, photo_url, company";
export const PUBLIC_SESSION_SELECT = `${SESSION_COLUMNS}, session_speakers(role, position, speakers(${PUBLIC_SESSION_SPEAKER_COLUMNS}))`;

/** Prelegent sesji z publicznego cache (PUBLIC_SESSION_SPEAKER_COLUMNS). */
export type PublicSessionSpeaker = Pick<Speaker, "id" | "first_name" | "last_name" | "photo_url" | "company">;

type SessionRow = Omit<Session, "speakers"> & {
  session_speakers: {
    role: SessionSpeakerRole;
    position: number;
    speakers: Speaker | null;
  }[] | null;
};

/** Wiersze z SESSION_SELECT → sesje z prelegentami w kolejności. */
export function mapSessionRows(data: unknown): Session[] {
  return ((data ?? []) as unknown as SessionRow[]).map(mapSession);
}

function mapSession(row: SessionRow): Session {
  const { session_speakers, ...rest } = row;
  const speakers = (session_speakers ?? [])
    .filter((link) => link.speakers !== null)
    .sort((a, b) => a.position - b.position)
    .map((link) => ({
      speaker: link.speakers as Speaker,
      role: link.role,
    }));

  return { ...rest, speakers };
}

export async function getEventSessions(eventId: string): Promise<Session[]> {
  const supabase = await createClient();
  const { data } = await supabase
    .from("sessions")
    .select(SESSION_SELECT)
    .eq("event_id", eventId)
    .order("starts_at", { ascending: true });

  return ((data ?? []) as unknown as SessionRow[]).map(mapSession);
}

/**
 * Wariant dla stron uczestnika (service_role) — autoryzacja jest już
 * ustalona przez getCurrentAttendee() przed wywołaniem tej funkcji, więc nie
 * ograniczamy się do publicznej polityki RLS "tylko published/live"; dawni
 * uczestnicy zachowują wgląd w agendę także po zakończeniu eventu.
 */
export async function getEventSessionsForParticipant(
  eventId: string,
): Promise<Session[]> {
  const supabase = createAdminClient();
  const { data, error } = await supabase
    .from("sessions")
    .select(SESSION_SELECT)
    .eq("event_id", eventId)
    .order("starts_at", { ascending: true });

  // Błąd bazy to nie „brak sesji” (pusta agenda albo 404 trwającej sesji).
  throwIfDbError("sessions", error);
  return ((data ?? []) as unknown as SessionRow[]).map(mapSession);
}

/**
 * Pojedyncza sesja eventu (service_role) — po autoryzacji uczestnika/organizatora
 * w wywołującym. Sprawdza przynależność do eventu (ID sesji z URL-a nie wystarczy).
 */
export async function getEventSessionById(
  eventId: string,
  sessionId: string,
): Promise<Session | null> {
  const supabase = createAdminClient();
  const { data, error } = await supabase
    .from("sessions")
    .select(SESSION_SELECT)
    .eq("event_id", eventId)
    .eq("id", sessionId)
    .maybeSingle();

  throwIfDbError("session", error);
  return data ? mapSession(data as unknown as SessionRow) : null;
}
