/**
 * Getter dla widoku uczestnika „Mój mixer".
 * Tożsamość uczestnika ustalana wyłącznie serwerowo przez getCurrentAttendee(slug).
 * Nigdy nie przyjmuje attendeeId od klienta.
 */

import { cache } from "react";
import { createAdminClient } from "@/lib/supabase/admin";
import { getCurrentAttendee } from "@/lib/attendee-session";
import { isTransientDbError, throwIfDbError } from "@/lib/db-errors";
import { selectAllById } from "@/lib/paginate";

export type MixerRoundLiveStatus = "pending" | "active" | "done";

export type MyMixerRound = {
  roundNumber: number;
  tableNumber: number;
  question: string | null;
  isBreakAfter: boolean;
  tablemates: { display_name: string; company: string | null }[];
  liveStatus: MixerRoundLiveStatus;
  startedAt: string | null;
};

export type MyMixerData = {
  mixerName: string;
  roundMinutes: number;
  breakMinutes: number;
  breakAfterRound: number | null;
  rounds: MyMixerRound[];
  isLive: boolean;
  isFinished: boolean;
};

/** Statusy mixera widoczne dla uczestnika (też flaga wydarzenia w getPublicEventFlags). */
export const VISIBLE_MIXER_STATUSES = ["generated", "locked", "running", "finished"] as const;

type MixerCandidate = {
  id: string;
  name: string;
  event_id: string;
  status: string;
  rounds_count: number;
  round_minutes: number;
  break_minutes: number;
  break_after_round: number | null;
  updated_at: string;
  created_at: string;
};

const STATUS_PRIORITY: Record<string, number> = {
  running: 0,
  locked: 1,
  generated: 1,
  finished: 2,
};

/**
 * Wybiera jeden mixer do pokazania uczestnikowi, gdy jest w kilku mikserach
 * tego samego wydarzenia. Kolejność deterministyczna:
 * 1. trwający (running), 2. przygotowany (locked/generated), 3. zakończony;
 * w obrębie grupy — ostatnio aktualizowany, potem najnowszy, potem po id.
 */
export function pickMixerForAttendee<T extends Pick<MixerCandidate, "id" | "status" | "updated_at" | "created_at">>(
  mixers: T[],
): T | null {
  const visible = mixers.filter((m) => m.status in STATUS_PRIORITY);
  if (visible.length === 0) return null;
  return [...visible].sort(
    (a, b) =>
      STATUS_PRIORITY[a.status] - STATUS_PRIORITY[b.status] ||
      (b.updated_at ?? "").localeCompare(a.updated_at ?? "") ||
      (b.created_at ?? "").localeCompare(a.created_at ?? "") ||
      a.id.localeCompare(b.id),
  )[0];
}

const MIXER_COLUMNS =
  "id, name, event_id, status, rounds_count, round_minutes, break_minutes, break_after_round, updated_at, created_at";

/**
 * Aktywne wpisy uczestnika we wszystkich mikserach + wybrany mixer
 * (opcjonalnie zawężony do eventu). Nie używa maybeSingle — uczestnik może
 * być w kilku mikserach. Jedno zapytanie: wpisy z osadzonym mikserem (mixers!inner),
 * filtr statusu i eventu po stronie bazy. Błąd odczytu rzuca TransientDbError (≠ „brak mixera”).
 */
async function findAttendeeMixer(
  supabase: ReturnType<typeof createAdminClient>,
  attendeeId: string,
  eventId?: string,
): Promise<{ participantId: string; mixer: MixerCandidate } | null> {
  let query = supabase
    .from("mixer_participants")
    .select(`id, mixer_id, mixers!inner(${MIXER_COLUMNS})`)
    .eq("attendee_id", attendeeId)
    .eq("status", "active")
    .in("mixers.status", [...VISIBLE_MIXER_STATUSES]);
  if (eventId) query = query.eq("mixers.event_id", eventId);
  const { data, error } = await query;
  throwIfDbError("attendee mixers", error);

  const rows = ((data ?? []) as unknown as { id: string; mixer_id: string; mixers: MixerCandidate | null }[]).filter(
    (r): r is { id: string; mixer_id: string; mixers: MixerCandidate } => r.mixers != null,
  );
  const picked = pickMixerForAttendee(rows.map((r) => r.mixers));
  if (!picked) return null;
  const participant = rows.find((r) => r.mixer_id === picked.id);
  if (!participant) return null;
  return { participantId: participant.id, mixer: picked };
}

/**
 * Szybkie sprawdzenie (bez pełnych danych): czy uczestnik ma aktywny plan mixera.
 * Używane w layout + home page do warunkowego wyświetlania kafelka/linku — dlatego chwilowy
 * błąd bazy daje tu false (brak kafelka) zamiast wywracać całą stronę. Strona /mixer
 * (getMixerForAttendee) rzuca i pokazuje ekran „Spróbuj ponownie”.
 * cache(): layout i strona główna w jednym żądaniu pytają bazę raz (argument prymitywny).
 */
export const hasActiveMixerForAttendee = cache(async (attendeeId: string): Promise<boolean> => {
  try {
    const supabase = createAdminClient();
    return (await findAttendeeMixer(supabase, attendeeId)) !== null;
  } catch (e) {
    if (!isTransientDbError(e)) throw e;
    console.error(`[mixer] ${e.message}`);
    return false;
  }
});

export async function getMixerForAttendee(
  slug: string,
): Promise<MyMixerData | null> {
  const attendee = await getCurrentAttendee(slug);
  if (!attendee) return null;

  const supabase = createAdminClient();

  // Mixer musi należeć do eventu uczestnika i być wygenerowany/zablokowany/trwający/zakończony
  const found = await findAttendeeMixer(supabase, attendee.id, attendee.event_id);
  if (!found) return null;

  const { participantId, mixer: m } = found;
  const mixer_id = m.id;

  // Pobierz przydziały tego uczestnika, ice-breakery i live state rund równolegle
  const [
    { data: assignments, error: assignmentsError },
    icebreakers,
    { data: liveRoundsData, error: liveRoundsError },
  ] = await Promise.all([
    supabase
      .from("mixer_assignments")
      .select("round_number, table_number")
      .eq("mixer_id", mixer_id)
      .eq("participant_id", participantId)
      .order("round_number"),
    // Rundy × stoły — komplet stronami po id (błąd rzuca TransientDbError).
    selectAllById<{ id: string; round_number: number; table_number: number; question: string }>(
      "mixer icebreakers",
      (after, size) => {
        let q = supabase
          .from("mixer_icebreakers")
          .select("id, round_number, table_number, question")
          .eq("mixer_id", mixer_id);
        if (after != null) q = q.gt("id", after);
        return q.order("id").limit(size);
      },
    ),
    supabase
      .from("mixer_rounds")
      .select("round_number, status, started_at")
      .eq("mixer_id", mixer_id),
  ]);

  // Bez przydziałów plan byłby pusty, bez rund — „oczekuje” zamiast „trwa”: błąd ≠ pusty wynik.
  throwIfDbError("mixer assignments", assignmentsError);
  throwIfDbError("mixer rounds", liveRoundsError);

  const icebreakerMap = new Map(icebreakers.map((ib) => [`${ib.round_number}:${ib.table_number}`, ib.question]));

  const liveRoundMap = new Map(
    ((liveRoundsData ?? []) as { round_number: number; status: string; started_at: string | null }[]).map(
      (r) => [r.round_number, r],
    ),
  );

  // Współuczestnicy stołów: komplet przydziałów i uczestników mixera stronami po id (uczestnicy × rundy
  // łatwo przekracza limit 1000 wierszy PostgREST — część współbiesiadników znikała). Błąd rzuca.
  const [allAssignments, allParticipants] = await Promise.all([
    selectAllById<{ id: string; round_number: number; table_number: number; participant_id: string }>(
      "mixer table assignments",
      (after, size) => {
        let q = supabase
          .from("mixer_assignments")
          .select("id, round_number, table_number, participant_id")
          .eq("mixer_id", mixer_id);
        if (after != null) q = q.gt("id", after);
        return q.order("id").limit(size);
      },
    ),
    selectAllById<{ id: string; display_name: string; company: string | null }>("mixer tablemates", (after, size) => {
      let q = supabase
        .from("mixer_participants")
        .select("id, display_name, company")
        .eq("mixer_id", mixer_id)
        .eq("status", "active");
      if (after != null) q = q.gt("id", after);
      return q.order("id").limit(size);
    }),
  ]);

  const participantInfoMap = new Map(allParticipants.map((p) => [p.id, p]));

  // Buduj tabelę: (round, table) → lista participant_id
  const tableAssignmentMap = new Map<string, string[]>();
  for (const a of allAssignments) {
    const key = `${a.round_number}:${a.table_number}`;
    if (!tableAssignmentMap.has(key)) tableAssignmentMap.set(key, []);
    tableAssignmentMap.get(key)!.push(a.participant_id);
  }

  const rounds: MyMixerRound[] = ((assignments ?? []) as { round_number: number; table_number: number }[]).map(
    (a) => {
      const key = `${a.round_number}:${a.table_number}`;
      const tablePids = tableAssignmentMap.get(key) ?? [];
      const tablemates = tablePids
        .filter((pid) => pid !== participantId)
        .map((pid) => participantInfoMap.get(pid))
        .filter((p): p is NonNullable<typeof p> => p != null)
        .map((p) => ({ display_name: p.display_name, company: p.company }));

      const live = liveRoundMap.get(a.round_number);
      return {
        roundNumber: a.round_number,
        tableNumber: a.table_number,
        question: icebreakerMap.get(key) ?? null,
        isBreakAfter: m.break_after_round === a.round_number,
        tablemates,
        liveStatus: ((live?.status ?? "pending") as MixerRoundLiveStatus),
        startedAt: live?.started_at ?? null,
      };
    },
  );

  return {
    mixerName: m.name,
    roundMinutes: m.round_minutes,
    breakMinutes: m.break_minutes,
    breakAfterRound: m.break_after_round,
    rounds,
    isLive: m.status === "running",
    isFinished: m.status === "finished",
  };
}
