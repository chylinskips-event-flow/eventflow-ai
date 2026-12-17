"use server";

import { revalidatePath } from "next/cache";
import { createAdminClient } from "@/lib/supabase/admin";
import { getOwnEvent } from "@/lib/events";
import { assign, computeQuality, assignRemaining } from "@/lib/mixer/assign";
import type { RoundAssignment, TableAssignment } from "@/lib/mixer/assign";
import { assignIcebreakers, nextUnusedQuestion } from "@/lib/mixer/icebreakers";
import type { MixerRow } from "@/lib/mixer/getters";
import { featureGate } from "@/lib/entitlements";
import { fetchAllByKey } from "@/lib/paginate";
import { invalidatePublicEvent } from "@/lib/public-event-tags";

export type MixerFormState = {
  status: "idle" | "success" | "error";
  message?: string;
  /** Zwracane przez recomputeRemaining gdy zmniejszono liczbę stolików */
  actualTableCount?: number;
};

function revalidate(eventId: string) {
  revalidatePath(`/admin/events/${eventId}/mixer`);
}

function revalidateMixer(eventId: string, mixerId: string) {
  revalidatePath(`/admin/events/${eventId}/mixer`);
  revalidatePath(`/admin/events/${eventId}/mixer/${mixerId}`);
}

/**
 * Po zmianie statusu mixera: flaga „wydarzenie ma mixer widoczny dla uczestnika” (getPublicEventFlags)
 * jest we wspólnym cache wydarzenia — bez czyszczenia kafelek „Mój mixer” pojawiłby się dopiero po TTL.
 */
function mixerStatusChanged(eventId: string) {
  invalidatePublicEvent(eventId);
}

const MIXER_NOT_FOUND: MixerFormState = { status: "error", message: "Mixer nie znaleziony." };

const READ_ERROR: MixerFormState = {
  status: "error",
  message: "Nie udało się odczytać danych mixera. Spróbuj ponownie.",
};

/** Id uczestników w jednym .in(): dłuższa lista przekracza limit długości adresu zapytania. */
const IN_CHUNK = 200;

type AssignmentRow = { id: string; round_number: number; table_number: number; participant_id: string };

/**
 * Komplet wierszy stronami po id: PostgREST oddaje najwyżej 1000 wierszy na zapytanie (po cichu),
 * a przydziałów jest uczestnicy × rundy. Błąd = null (wywołujący przerywa, zanim cokolwiek zapisze).
 */
async function readAllById<T extends { id: string }>(
  scope: string,
  page: (after: string | null, size: number) => PromiseLike<{ data: T[] | null; error: unknown }>,
): Promise<T[] | null> {
  const { data, error } = await fetchAllByKey<T>(page);
  if (error) {
    console.error(`[mixer] ${scope} read failed:`, (error as { code?: string }).code ?? "unknown");
    return null;
  }
  return data;
}

/** Aktywni uczestnicy mixera (id), w stałej kolejności po id — algorytm z ziarnem daje ten sam plan. */
function readActiveParticipantIds(supabase: ReturnType<typeof createAdminClient>, mixerId: string) {
  return readAllById<{ id: string }>("active participants", (after, size) => {
    let q = supabase
      .from("mixer_participants")
      .select("id")
      .eq("mixer_id", mixerId)
      .eq("status", "active")
      .order("id", { ascending: true })
      .limit(size);
    if (after !== null) q = q.gt("id", after);
    return q;
  });
}

/** Przydziały pogrupowane w stoliki, posortowane po rundzie i stoliku (stała kolejność). */
function groupAssignments(rows: AssignmentRow[]): RoundAssignment[] {
  const grouped = new Map<string, RoundAssignment>();
  for (const row of rows) {
    const key = `${row.round_number}:${row.table_number}`;
    if (!grouped.has(key)) {
      grouped.set(key, { roundNumber: row.round_number, tableNumber: row.table_number, participantIds: [] });
    }
    grouped.get(key)!.participantIds.push(row.participant_id);
  }
  return [...grouped.values()].sort((a, b) => a.roundNumber - b.roundNumber || a.tableNumber - b.tableNumber);
}

/**
 * Status mixera, o ile należy on do wskazanego wydarzenia (null = brak / inne wydarzenie).
 * Wołać po getOwnEvent(eventId) — razem dają pewność, że mixer należy do organizatora.
 */
async function getOwnedMixerStatus(
  mixerId: string,
  eventId: string,
  supabase: ReturnType<typeof createAdminClient>,
): Promise<string | null> {
  const { data } = await supabase
    .from("mixers")
    .select("status")
    .eq("id", mixerId)
    .eq("event_id", eventId)
    .maybeSingle();
  return (data as { status: string } | null)?.status ?? null;
}

async function checkEditable(
  mixerId: string,
  eventId: string,
  supabase: ReturnType<typeof createAdminClient>,
): Promise<MixerFormState | null> {
  const s = await getOwnedMixerStatus(mixerId, eventId, supabase);
  if (s === null) return MIXER_NOT_FOUND;
  if (s === "locked" || s === "running" || s === "finished") {
    return { status: "error", message: "Mixer jest zablokowany lub aktywny. Odblokuj go przed zmianami." };
  }
  return null;
}

// ── createMixer ─────────────────────────────────────────────────────────────

export async function createMixer(
  eventId: string,
  _prev: MixerFormState,
  formData: FormData,
): Promise<MixerFormState> {
  const event = await getOwnEvent(eventId);
  if (!event) return { status: "error", message: "Event nie znaleziony." };
  const gate = await featureGate(event.organization_id, "business_mixer");
  if (!gate.ok) return { status: "error", message: gate.message };

  const name = (formData.get("name") as string)?.trim();
  if (!name) return { status: "error", message: "Podaj nazwę mixera." };

  const supabase = createAdminClient();
  const { error } = await supabase.from("mixers").insert({
    event_id: eventId,
    name,
  });

  if (error) return { status: "error", message: "Nie udało się utworzyć mixera." };

  revalidate(eventId);
  return { status: "success", message: "Mixer utworzony." };
}

// ── updateParams ─────────────────────────────────────────────────────────────

export async function updateParams(
  mixerId: string,
  eventId: string,
  _prev: MixerFormState,
  formData: FormData,
): Promise<MixerFormState> {
  const event = await getOwnEvent(eventId);
  if (!event) return { status: "error", message: "Event nie znaleziony." };

  const supabase = createAdminClient();
  const blocked = await checkEditable(mixerId, eventId, supabase);
  if (blocked) return blocked;

  const table_count      = parseInt(formData.get("table_count")      as string, 10);
  const seat_min         = parseInt(formData.get("seat_min")         as string, 10);
  const seat_max         = parseInt(formData.get("seat_max")         as string, 10);
  const rounds_count     = parseInt(formData.get("rounds_count")     as string, 10);
  const round_minutes    = parseInt(formData.get("round_minutes")    as string, 10);
  const break_minutes    = parseInt(formData.get("break_minutes")    as string, 10);
  const breakAfterRaw    = (formData.get("break_after_round") as string)?.trim();
  const break_after_round = breakAfterRaw === "" || breakAfterRaw == null
    ? null
    : parseInt(breakAfterRaw, 10);

  if (
    isNaN(table_count) || table_count < 1 ||
    isNaN(seat_min)    || seat_min < 2    ||
    isNaN(seat_max)    || seat_max < seat_min ||
    isNaN(rounds_count)  || rounds_count < 1  ||
    isNaN(round_minutes) || round_minutes < 1  ||
    isNaN(break_minutes) || break_minutes < 0
  ) {
    return { status: "error", message: "Sprawdź wartości parametrów." };
  }

  if (break_after_round !== null && (isNaN(break_after_round) || break_after_round < 1 || break_after_round >= rounds_count)) {
    return { status: "error", message: "Przerwa musi być po rundzie 1...(rundy-1)." };
  }

  const { error } = await supabase
    .from("mixers")
    .update({
      table_count,
      seat_min,
      seat_max,
      rounds_count,
      round_minutes,
      break_minutes,
      break_after_round,
      updated_at: new Date().toISOString(),
    })
    .eq("id", mixerId)
    .eq("event_id", eventId);

  if (error) return { status: "error", message: "Nie udało się zapisać parametrów." };

  revalidate(eventId);
  return { status: "success", message: "Parametry zapisane." };
}

// ── addParticipants ──────────────────────────────────────────────────────────

export async function addParticipants(
  mixerId: string,
  eventId: string,
  attendeeIds: string[],
): Promise<MixerFormState> {
  const event = await getOwnEvent(eventId);
  if (!event) return { status: "error", message: "Event nie znaleziony." };

  if (attendeeIds.length === 0) return { status: "success" };

  const supabase = createAdminClient();
  const blocked = await checkEditable(mixerId, eventId, supabase);
  if (blocked) return blocked;

  // Snapshot display_name + company z tabeli attendees — paczkami (limit długości adresu i 1000 wierszy).
  const ids = [...new Set(attendeeIds)];
  const attendees: { id: string; first_name: string; last_name: string; company: string | null }[] = [];
  for (let i = 0; i < ids.length; i += IN_CHUNK) {
    const { data, error: fetchErr } = await supabase
      .from("attendees")
      .select("id, first_name, last_name, company")
      .in("id", ids.slice(i, i + IN_CHUNK))
      .eq("event_id", eventId);
    if (fetchErr || !data) {
      return { status: "error", message: "Nie udało się pobrać uczestników." };
    }
    attendees.push(...data);
  }

  const rows = attendees.map(
    (a) => ({
      mixer_id:     mixerId,
      attendee_id:  a.id,
      display_name: `${a.first_name} ${a.last_name}`.trim(),
      company:      a.company ?? null,
      status:       "active" as const,
    }),
  );

  const { error } = await supabase
    .from("mixer_participants")
    .upsert(rows, { onConflict: "mixer_id,attendee_id", ignoreDuplicates: false });

  if (error) return { status: "error", message: "Nie udało się dodać uczestników." };

  revalidate(eventId);
  return { status: "success", message: `Dodano ${rows.length} uczestników.` };
}

// ── setParticipantStatus ─────────────────────────────────────────────────────

export async function setParticipantStatus(
  participantId: string,
  mixerId: string,
  eventId: string,
  status: "active" | "absent" | "dropped",
): Promise<MixerFormState> {
  const event = await getOwnEvent(eventId);
  if (!event) return { status: "error", message: "Event nie znaleziony." };

  const supabase = createAdminClient();
  const blocked = await checkEditable(mixerId, eventId, supabase);
  if (blocked) return blocked;

  const { error } = await supabase
    .from("mixer_participants")
    .update({ status })
    .eq("id", participantId)
    .eq("mixer_id", mixerId);

  if (error) return { status: "error", message: "Nie udało się zmienić statusu." };

  revalidate(eventId);
  return { status: "success" };
}

// ── generatePlan (shared core) ───────────────────────────────────────────────

async function runGenerate(
  mixerId: string,
  eventId: string,
  overrideSeed?: number,
): Promise<MixerFormState> {
  const supabase = createAdminClient();

  // 1. Pobierz mixer i zweryfikuj ownership (event_id match)
  const { data: mixerRaw } = await supabase
    .from("mixers")
    .select("*")
    .eq("id", mixerId)
    .eq("event_id", eventId)
    .maybeSingle();

  if (!mixerRaw) return { status: "error", message: "Mixer nie znaleziony." };
  const mixer = mixerRaw as MixerRow;

  // Blokada edycji gdy mixer jest w trakcie biegu
  if (mixer.status === "running" || mixer.status === "finished") {
    return { status: "error", message: "Mixer jest aktywny. Zatrzymaj go przed zmianami." };
  }

  const seed = overrideSeed ?? mixer.seed;

  // Jeśli nowe ziarno — zaktualizuj w DB przed generacją
  if (overrideSeed !== undefined) {
    await supabase
      .from("mixers")
      .update({ seed: overrideSeed, updated_at: new Date().toISOString() })
      .eq("id", mixerId)
      .eq("event_id", eventId);
  }

  // 2. Pobierz aktywnych uczestników (komplet, stała kolejność)
  const participants = await readActiveParticipantIds(supabase, mixerId);
  if (!participants) return READ_ERROR;

  const pids = participants.map((p) => p.id);

  if (pids.length < 2) {
    return { status: "error", message: "Potrzeba co najmniej 2 aktywnych uczestników." };
  }

  // 3. Uruchom algorytm
  const result = assign({
    participantIds: pids,
    rounds:     mixer.rounds_count,
    tableCount: mixer.table_count,
    seatMin:    mixer.seat_min,
    seatMax:    mixer.seat_max,
    seed,
  });

  if (!result.quality.feasible) {
    return {
      status: "error",
      message: result.quality.infeasibleReason ?? "Plan jest niewykonalny. Zmień parametry stolików.",
    };
  }

  // 4. Usuń stary plan
  await Promise.all([
    supabase.from("mixer_assignments").delete().eq("mixer_id", mixerId),
    supabase.from("mixer_icebreakers").delete().eq("mixer_id", mixerId),
  ]);

  // 5. Wstaw nowe przydziały (batch)
  const assignmentRows = result.rounds.flatMap((round, ri) =>
    round.flatMap((table) =>
      table.participantIds.map((pid) => ({
        mixer_id:      mixerId,
        round_number:  ri + 1,
        table_number:  table.tableNumber,
        participant_id: pid,
      })),
    ),
  );

  const { error: assignErr } = await supabase
    .from("mixer_assignments")
    .insert(assignmentRows);

  if (assignErr) return { status: "error", message: "Błąd zapisu przydziałów." };

  // 6. Wstaw ice-breakery (batch)
  const icebreakerAssignments = assignIcebreakers(result.rounds, seed);
  const icebreakerRows = icebreakerAssignments.map((ib) => ({
    mixer_id:     mixerId,
    round_number: ib.roundNumber,
    table_number: ib.tableNumber,
    question:     ib.question,
    is_custom:    false,
  }));

  const { error: ibErr } = await supabase
    .from("mixer_icebreakers")
    .insert(icebreakerRows);

  if (ibErr) return { status: "error", message: "Błąd zapisu ice-breakerów." };

  // 7. Zaktualizuj status + quality
  await supabase
    .from("mixers")
    .update({
      status:     "generated",
      quality:    result.quality,
      updated_at: new Date().toISOString(),
    })
    .eq("id", mixerId)
    .eq("event_id", eventId);
  mixerStatusChanged(eventId);

  // 8. Reset + populate mixer_rounds (wszystkie pending)
  await supabase.from("mixer_rounds").delete().eq("mixer_id", mixerId);
  const roundRows = Array.from({ length: mixer.rounds_count }, (_, i) => ({
    mixer_id:     mixerId,
    round_number: i + 1,
    status:       "pending" as const,
  }));
  await supabase.from("mixer_rounds").insert(roundRows);

  revalidate(eventId);
  return { status: "success", message: "Plan wygenerowany." };
}

// ── generatePlan ─────────────────────────────────────────────────────────────

export async function generatePlan(
  mixerId: string,
  eventId: string,
): Promise<MixerFormState> {
  const event = await getOwnEvent(eventId);
  if (!event) return { status: "error", message: "Event nie znaleziony." };
  const gate = await featureGate(event.organization_id, "business_mixer");
  if (!gate.ok) return { status: "error", message: gate.message };

  return runGenerate(mixerId, eventId);
}

// ── rerollPlan ───────────────────────────────────────────────────────────────

export async function rerollPlan(
  mixerId: string,
  eventId: string,
): Promise<MixerFormState> {
  const event = await getOwnEvent(eventId);
  if (!event) return { status: "error", message: "Event nie znaleziony." };
  const gate = await featureGate(event.organization_id, "business_mixer");
  if (!gate.ok) return { status: "error", message: gate.message };

  const newSeed = Math.floor(Math.random() * 2147483647);
  return runGenerate(mixerId, eventId, newSeed);
}

// ── updateIcebreaker ─────────────────────────────────────────────────────────

export async function updateIcebreaker(
  icebreakerId: string,
  mixerId: string,
  eventId: string,
  question: string,
): Promise<MixerFormState> {
  const event = await getOwnEvent(eventId);
  if (!event) return { status: "error", message: "Event nie znaleziony." };

  const trimmed = question.trim();
  if (!trimmed) return { status: "error", message: "Pytanie nie może być puste." };

  const supabase = createAdminClient();
  if ((await getOwnedMixerStatus(mixerId, eventId, supabase)) === null) return MIXER_NOT_FOUND;

  const { error } = await supabase
    .from("mixer_icebreakers")
    .update({ question: trimmed, is_custom: true })
    .eq("id", icebreakerId)
    .eq("mixer_id", mixerId);

  if (error) return { status: "error", message: "Nie udało się zaktualizować pytania." };

  revalidate(eventId);
  return { status: "success", message: "Pytanie zaktualizowane." };
}

// ── replaceIcebreaker ────────────────────────────────────────────────────────

export async function replaceIcebreaker(
  icebreakerId: string,
  mixerId: string,
  eventId: string,
): Promise<MixerFormState> {
  const event = await getOwnEvent(eventId);
  if (!event) return { status: "error", message: "Event nie znaleziony." };

  const supabase = createAdminClient();
  if ((await getOwnedMixerStatus(mixerId, eventId, supabase)) === null) return MIXER_NOT_FOUND;

  // Pobierz zestaw już używanych pytań w tym mixerze
  const { data: existing } = await supabase
    .from("mixer_icebreakers")
    .select("question")
    .eq("mixer_id", mixerId);

  const usedQuestions = new Set(
    ((existing ?? []) as { question: string }[]).map((r) => r.question),
  );

  const next = nextUnusedQuestion(usedQuestions);
  if (!next) {
    return { status: "error", message: "Bank pytań wyczerpany: wszystkie pytania są już użyte." };
  }

  const { error } = await supabase
    .from("mixer_icebreakers")
    .update({ question: next, is_custom: false })
    .eq("id", icebreakerId)
    .eq("mixer_id", mixerId);

  if (error) return { status: "error", message: "Nie udało się wymienić pytania." };

  revalidate(eventId);
  return { status: "success", message: "Pytanie wymienione." };
}

// ── swapAssignments ──────────────────────────────────────────────────────────

export async function swapAssignments(
  eventId: string,
  mixerId: string,
  roundNumber: number,
  pidA: string,
  pidB: string,
): Promise<MixerFormState> {
  const event = await getOwnEvent(eventId);
  if (!event) return { status: "error", message: "Event nie znaleziony." };

  const supabase = createAdminClient();

  // Sprawdź status i pobierz seat_min/seat_max
  const { data: mixerRaw } = await supabase
    .from("mixers")
    .select("status, seat_min, seat_max")
    .eq("id", mixerId)
    .eq("event_id", eventId)
    .maybeSingle();

  if (!mixerRaw) return { status: "error", message: "Mixer nie znaleziony." };
  const mixer = mixerRaw as { status: string; seat_min: number; seat_max: number };

  if (mixer.status !== "generated") {
    return { status: "error", message: "Zamiana dozwolona tylko w stanie Wygenerowany." };
  }

  // Pobierz przydziały dla danej rundy
  const { data: rows } = await supabase
    .from("mixer_assignments")
    .select("id, participant_id, table_number")
    .eq("mixer_id", mixerId)
    .eq("round_number", roundNumber);

  const assignments = (rows ?? []) as { id: string; participant_id: string; table_number: number }[];

  const rowA = assignments.find((r) => r.participant_id === pidA);
  const rowB = assignments.find((r) => r.participant_id === pidB);

  if (!rowA || !rowB) {
    return { status: "error", message: "Nie znaleziono uczestników w tej rundzie." };
  }

  if (rowA.table_number === rowB.table_number) {
    return { status: "error", message: "Uczestnicy są przy tym samym stole." };
  }

  // Guard pojemności: po zamianie każdy stół ma ten sam rozmiar (A↔B jest trivially OK),
  // ale sprawdzamy seat_min/seat_max dla pewności
  const sizeA = assignments.filter((r) => r.table_number === rowA.table_number).length;
  const sizeB = assignments.filter((r) => r.table_number === rowB.table_number).length;

  if (sizeA < mixer.seat_min || sizeA > mixer.seat_max || sizeB < mixer.seat_min || sizeB > mixer.seat_max) {
    return { status: "error", message: "Zamiana naruszyłaby ograniczenia pojemności stołów." };
  }

  // Wykonaj swap
  await Promise.all([
    supabase
      .from("mixer_assignments")
      .update({ table_number: rowB.table_number })
      .eq("id", rowA.id),
    supabase
      .from("mixer_assignments")
      .update({ table_number: rowA.table_number })
      .eq("id", rowB.id),
  ]);

  // Przelicz quality ze wszystkich rund (komplet przydziałów). Gdy odczyt się nie uda, zostaje
  // poprzednia ocena — lepsza nieaktualna niż policzona z części planu.
  const allRows = await readAllById<AssignmentRow>("assignments (quality)", (after, size) => {
    let q = supabase
      .from("mixer_assignments")
      .select("id, round_number, table_number, participant_id")
      .eq("mixer_id", mixerId)
      .order("id", { ascending: true })
      .limit(size);
    if (after !== null) q = q.gt("id", after);
    return q;
  });

  if (allRows) {
    const quality = computeQuality(groupAssignments(allRows));
    await supabase
      .from("mixers")
      .update({ quality, updated_at: new Date().toISOString() })
      .eq("id", mixerId)
      .eq("event_id", eventId);
  }

  revalidateMixer(eventId, mixerId);
  return { status: "success" };
}

// ── lockMixer ────────────────────────────────────────────────────────────────

export async function lockMixer(
  eventId: string,
  mixerId: string,
): Promise<MixerFormState> {
  const event = await getOwnEvent(eventId);
  if (!event) return { status: "error", message: "Event nie znaleziony." };

  const supabase = createAdminClient();

  const { data } = await supabase
    .from("mixers")
    .select("status")
    .eq("id", mixerId)
    .eq("event_id", eventId)
    .maybeSingle();

  const s = (data as { status: string } | null)?.status;
  if (s !== "generated") {
    return { status: "error", message: "Można zablokować tylko wygenerowany mixer." };
  }

  await supabase
    .from("mixers")
    .update({ status: "locked", updated_at: new Date().toISOString() })
    .eq("id", mixerId)
    .eq("event_id", eventId);
  mixerStatusChanged(eventId);

  revalidateMixer(eventId, mixerId);
  return { status: "success" };
}

// ── unlockMixer ──────────────────────────────────────────────────────────────

export async function unlockMixer(
  eventId: string,
  mixerId: string,
): Promise<MixerFormState> {
  const event = await getOwnEvent(eventId);
  if (!event) return { status: "error", message: "Event nie znaleziony." };

  const supabase = createAdminClient();

  const { data } = await supabase
    .from("mixers")
    .select("status")
    .eq("id", mixerId)
    .eq("event_id", eventId)
    .maybeSingle();

  const s = (data as { status: string } | null)?.status;
  if (s !== "locked") {
    return { status: "error", message: "Można odblokować tylko zablokowany mixer." };
  }

  await supabase
    .from("mixers")
    .update({ status: "generated", updated_at: new Date().toISOString() })
    .eq("id", mixerId)
    .eq("event_id", eventId);
  mixerStatusChanged(eventId);

  revalidateMixer(eventId, mixerId);
  return { status: "success" };
}

// ── rotatePresentToken ───────────────────────────────────────────────────────
// Nowy link rzutnika: stary przestaje działać od razu (np. gdy wyciekł albo został na ekranie).

export async function rotatePresentToken(
  eventId: string,
  mixerId: string,
): Promise<MixerFormState> {
  const event = await getOwnEvent(eventId);
  if (!event) return { status: "error", message: "Event nie znaleziony." };

  const { data, error } = await createAdminClient()
    .from("mixers")
    .update({ present_token: crypto.randomUUID(), updated_at: new Date().toISOString() })
    .eq("id", mixerId)
    .eq("event_id", eventId)
    .select("id");

  if (error) return { status: "error", message: "Nie udało się utworzyć nowego linku." };
  if (!data?.length) return MIXER_NOT_FOUND;

  revalidateMixer(eventId, mixerId);
  return { status: "success", message: "Nowy link rzutnika gotowy. Stary już nie działa." };
}

// ── startMixer ───────────────────────────────────────────────────────────────

export async function startMixer(
  mixerId: string,
  eventId: string,
): Promise<MixerFormState> {
  const event = await getOwnEvent(eventId);
  if (!event) return { status: "error", message: "Event nie znaleziony." };
  const gate = await featureGate(event.organization_id, "business_mixer");
  if (!gate.ok) return { status: "error", message: gate.message };

  const supabase = createAdminClient();

  const { data: mixerRaw } = await supabase
    .from("mixers")
    .select("id, status")
    .eq("id", mixerId)
    .eq("event_id", eventId)
    .maybeSingle();

  if (!mixerRaw) return { status: "error", message: "Mixer nie znaleziony." };
  const mixer = mixerRaw as { id: string; status: string };

  if (mixer.status !== "generated" && mixer.status !== "locked") {
    return { status: "error", message: "Mixer musi być wygenerowany lub zablokowany." };
  }

  const { data: round1Raw } = await supabase
    .from("mixer_rounds")
    .select("id, status")
    .eq("mixer_id", mixerId)
    .eq("round_number", 1)
    .maybeSingle();

  if (!round1Raw || (round1Raw as { status: string }).status !== "pending") {
    return { status: "error", message: "Runda 1 nie istnieje lub nie jest w stanie pending." };
  }

  const now = new Date().toISOString();

  const { error } = await supabase
    .from("mixer_rounds")
    .update({ status: "active", started_at: now })
    .eq("id", (round1Raw as { id: string }).id);

  if (error) return { status: "error", message: "Nie udało się uruchomić rundy." };

  await supabase
    .from("mixers")
    .update({ status: "running", updated_at: now })
    .eq("id", mixerId)
    .eq("event_id", eventId);
  mixerStatusChanged(eventId);

  revalidateMixer(eventId, mixerId);
  return { status: "success", message: "Mixer uruchomiony. Runda 1 aktywna." };
}

// ── nextRound ────────────────────────────────────────────────────────────────

export async function nextRound(
  mixerId: string,
  eventId: string,
): Promise<MixerFormState> {
  const event = await getOwnEvent(eventId);
  if (!event) return { status: "error", message: "Event nie znaleziony." };

  const supabase = createAdminClient();

  const mixerStatus = await getOwnedMixerStatus(mixerId, eventId, supabase);
  if (mixerStatus === null) return MIXER_NOT_FOUND;
  if (mixerStatus !== "running") {
    return { status: "error", message: "Mixer nie jest uruchomiony." };
  }

  const { data: activeRaw } = await supabase
    .from("mixer_rounds")
    .select("id, round_number")
    .eq("mixer_id", mixerId)
    .eq("status", "active")
    .maybeSingle();

  if (!activeRaw) {
    return { status: "error", message: "Brak aktywnej rundy." };
  }

  const active = activeRaw as { id: string; round_number: number };
  const now = new Date().toISOString();

  await supabase
    .from("mixer_rounds")
    .update({ status: "done" })
    .eq("id", active.id);

  const { data: nextRaw } = await supabase
    .from("mixer_rounds")
    .select("id")
    .eq("mixer_id", mixerId)
    .eq("round_number", active.round_number + 1)
    .maybeSingle();

  if (nextRaw) {
    await supabase
      .from("mixer_rounds")
      .update({ status: "active", started_at: now })
      .eq("id", (nextRaw as { id: string }).id);
  } else {
    await supabase
      .from("mixers")
      .update({ status: "finished", updated_at: now })
      .eq("id", mixerId)
      .eq("event_id", eventId);
    mixerStatusChanged(eventId);
  }

  revalidateMixer(eventId, mixerId);
  return { status: "success" };
}

// ── resetLive ────────────────────────────────────────────────────────────────

export async function resetLive(
  mixerId: string,
  eventId: string,
): Promise<MixerFormState> {
  const event = await getOwnEvent(eventId);
  if (!event) return { status: "error", message: "Event nie znaleziony." };

  const supabase = createAdminClient();

  const mixerStatus = await getOwnedMixerStatus(mixerId, eventId, supabase);
  if (mixerStatus === null) return MIXER_NOT_FOUND;
  if (mixerStatus !== "running" && mixerStatus !== "finished") {
    return { status: "error", message: "Reset możliwy tylko dla uruchomionego lub zakończonego mixera." };
  }

  await supabase
    .from("mixer_rounds")
    .update({ status: "pending", started_at: null })
    .eq("mixer_id", mixerId);

  const now = new Date().toISOString();
  await supabase
    .from("mixers")
    .update({ status: "generated", updated_at: now })
    .eq("id", mixerId)
    .eq("event_id", eventId);
  mixerStatusChanged(eventId);

  revalidateMixer(eventId, mixerId);
  return { status: "success", message: "Mixer zresetowany do stanu gotowości." };
}

// ── dropParticipant ──────────────────────────────────────────────────────────
// UWAGA: celowo pomija checkEditable — ta akcja jest dozwolona w stanie 'running'.

export async function dropParticipant(
  eventId: string,
  mixerId: string,
  participantId: string,
): Promise<MixerFormState> {
  const event = await getOwnEvent(eventId);
  if (!event) return { status: "error", message: "Brak dostępu." };

  const supabase = createAdminClient();

  const { data: mixer } = await supabase
    .from("mixers")
    .select("status")
    .eq("id", mixerId)
    .eq("event_id", eventId)
    .maybeSingle();

  if (!mixer) return { status: "error", message: "Mixer nie istnieje." };
  const mixerStatus = (mixer as { status: string }).status;
  if (!["running", "generated"].includes(mixerStatus)) {
    return { status: "error", message: "Oznaczenie rezygnacji możliwe tylko w trakcie lub przed startem mixera." };
  }

  const { error } = await supabase
    .from("mixer_participants")
    .update({ status: "dropped", dropped_at: new Date().toISOString() })
    .eq("id", participantId)
    .eq("mixer_id", mixerId);

  if (error) return { status: "error", message: "Nie udało się oznaczyć uczestnika." };

  revalidateMixer(eventId, mixerId);
  return { status: "success" };
}

// ── undropParticipant ────────────────────────────────────────────────────────
// UWAGA: celowo pomija checkEditable — ta akcja jest dozwolona w stanie 'running'.

export async function undropParticipant(
  eventId: string,
  mixerId: string,
  participantId: string,
): Promise<MixerFormState> {
  const event = await getOwnEvent(eventId);
  if (!event) return { status: "error", message: "Brak dostępu." };

  const supabase = createAdminClient();

  const { data: mixer } = await supabase
    .from("mixers")
    .select("status")
    .eq("id", mixerId)
    .eq("event_id", eventId)
    .maybeSingle();

  if (!mixer) return { status: "error", message: "Mixer nie istnieje." };
  const mixerStatus = (mixer as { status: string }).status;
  if (!["running", "generated"].includes(mixerStatus)) {
    return { status: "error", message: "Przywrócenie uczestnika możliwe tylko w trakcie lub przed startem mixera." };
  }

  const { error } = await supabase
    .from("mixer_participants")
    .update({ status: "active", dropped_at: null })
    .eq("id", participantId)
    .eq("mixer_id", mixerId);

  if (error) return { status: "error", message: "Nie udało się przywrócić uczestnika." };

  revalidateMixer(eventId, mixerId);
  return { status: "success" };
}

// ── recomputeRemaining ───────────────────────────────────────────────────────
// UWAGA: celowo pomija checkEditable — ta akcja jest dozwolona w stanie 'running'.
// ATOMOWOŚĆ: najpierw oblicz, sprawdź infeasible, dopiero potem DELETE+INSERT.

export async function recomputeRemaining(
  eventId: string,
  mixerId: string,
): Promise<MixerFormState> {
  const event = await getOwnEvent(eventId);
  if (!event) return { status: "error", message: "Brak dostępu." };

  const supabase = createAdminClient();

  const { data: mixerRaw } = await supabase
    .from("mixers")
    .select("*")
    .eq("id", mixerId)
    .eq("event_id", eventId)
    .maybeSingle();

  if (!mixerRaw) return { status: "error", message: "Mixer nie istnieje." };
  const mixer = mixerRaw as MixerRow;
  if (!["running", "generated"].includes(mixer.status)) {
    return { status: "error", message: "Przeliczenie możliwe tylko w trakcie lub przed startem mixera." };
  }

  // 1. Pobierz rundy
  const { data: rounds } = await supabase
    .from("mixer_rounds")
    .select("*")
    .eq("mixer_id", mixerId)
    .order("round_number");

  if (!rounds?.length) return { status: "error", message: "Brak rund do przeliczenia." };

  const pendingRoundNumbers = (rounds as { round_number: number; status: string }[])
    .filter((r) => r.status === "pending")
    .map((r) => r.round_number);

  if (pendingRoundNumbers.length === 0) {
    return { status: "error", message: "Brak rund do przeliczenia, bo wszystkie są zakończone." };
  }

  const doneAndActiveRoundNumbers = (rounds as { round_number: number; status: string }[])
    .filter((r) => r.status === "done" || r.status === "active")
    .map((r) => r.round_number);

  // 2. Pobierz aktywnych uczestników (komplet, stała kolejność)
  const participants = await readActiveParticipantIds(supabase, mixerId);
  if (!participants) return READ_ERROR;

  const activeIds = participants.map((p) => p.id);

  // 3. Pobierz przydziały dla rund done+active (dla seeding met) — komplet, inaczej algorytm
  // nie wie o części spotkań i sadza te same osoby ponownie razem. Błąd = przerwa przed zapisem.
  const completedRounds: RoundAssignment[] = [];
  if (doneAndActiveRoundNumbers.length > 0) {
    const assignments = await readAllById<AssignmentRow>("assignments (history)", (after, size) => {
      let q = supabase
        .from("mixer_assignments")
        .select("id, round_number, table_number, participant_id")
        .eq("mixer_id", mixerId)
        .in("round_number", doneAndActiveRoundNumbers)
        .order("id", { ascending: true })
        .limit(size);
      if (after !== null) q = q.gt("id", after);
      return q;
    });
    if (!assignments) return READ_ERROR;
    completedRounds.push(...groupAssignments(assignments));
  }

  // 4. OBLICZ NAJPIERW — sprawdź wykonalność PRZED dotknięciem DB
  const result = assignRemaining({
    activeIds,
    completedRounds,
    remainingRoundNumbers: pendingRoundNumbers,
    tableCount: mixer.table_count,
    seatMin: mixer.seat_min,
    seatMax: mixer.seat_max,
    seed: mixer.seed,
  });

  if (result.infeasible) {
    return { status: "error", message: result.infeasible };
  }

  // 5. Bezpiecznie usuwamy przydziały i ice-breakery tylko dla rund pending
  await supabase
    .from("mixer_assignments")
    .delete()
    .eq("mixer_id", mixerId)
    .in("round_number", pendingRoundNumbers);

  await supabase
    .from("mixer_icebreakers")
    .delete()
    .eq("mixer_id", mixerId)
    .in("round_number", pendingRoundNumbers);

  // 6. Wstaw nowe przydziały
  const allAssignmentRows = result.rounds.flatMap((ra) =>
    ra.participantIds.map((pid) => ({
      mixer_id: mixerId,
      round_number: ra.roundNumber,
      table_number: ra.tableNumber,
      participant_id: pid,
    })),
  );

  if (allAssignmentRows.length > 0) {
    const { error: assignErr } = await supabase.from("mixer_assignments").insert(allAssignmentRows);
    if (assignErr) return { status: "error", message: "Błąd zapisu przydziałów." };
  }

  // 7. Przypisz ice-breakery dla rund pending
  // Budujemy TableAssignment[][] w kolejności sortedPending, remapując roundNumbers
  const sortedPending = [...pendingRoundNumbers].sort((a, b) => a - b);
  const pendingRoundTableMap = new Map<number, Map<number, string[]>>();
  for (const ra of result.rounds) {
    if (!pendingRoundTableMap.has(ra.roundNumber)) {
      pendingRoundTableMap.set(ra.roundNumber, new Map());
    }
    pendingRoundTableMap.get(ra.roundNumber)!.set(ra.tableNumber, ra.participantIds);
  }
  const tableAssignmentsForIcebreakers: TableAssignment[][] = sortedPending.map((rn) => {
    const tableMap = pendingRoundTableMap.get(rn) ?? new Map<number, string[]>();
    return Array.from(tableMap.entries())
      .sort(([a], [b]) => a - b)
      .map(([tableNumber, participantIds]) => ({ tableNumber, participantIds }));
  });

  const icebreakerAssignments = assignIcebreakers(tableAssignmentsForIcebreakers, mixer.seed);
  const icebreakerRows = icebreakerAssignments.map((ib) => ({
    mixer_id: mixerId,
    round_number: sortedPending[ib.roundNumber - 1], // remap 1-based → rzeczywisty numer rundy
    table_number: ib.tableNumber,
    question: ib.question,
    is_custom: false,
  }));

  if (icebreakerRows.length > 0) {
    const { error: ibErr } = await supabase.from("mixer_icebreakers").insert(icebreakerRows);
    if (ibErr) return { status: "error", message: "Błąd zapisu ice-breakerów." };
  }

  // 8. Zaktualizuj quality
  const quality = computeQuality([...completedRounds, ...result.rounds]);
  await supabase
    .from("mixers")
    .update({ quality, updated_at: new Date().toISOString() })
    .eq("id", mixerId)
    .eq("event_id", eventId);

  revalidateMixer(eventId, mixerId);
  return { status: "success", actualTableCount: result.actualTableCount };
}
