import { cache } from "react";
import { createAdminClient } from "@/lib/supabase/admin";
import { toExcelCsv } from "@/lib/csv";
import {
  ACCESS_LEVEL_NAME_MAX,
  parseCapacity,
  pluralPeople,
  type AccessActionResult,
  type AccessAttendee,
  type AccessLevel,
  type AccessLevelSummary,
  type GrantCandidate,
} from "@/lib/access-levels-shared";
import type { CheckInResult } from "@/lib/reception";
import { isEventOpenForStaff } from "@/lib/staff-link";
import { selectAllById } from "@/lib/paginate";
import { throwIfDbError } from "@/lib/db-errors";

export type { AccessActionResult } from "@/lib/access-levels-shared";

type CheckedInBy = "organizer" | "staff";

const LEVEL_COLUMNS = "id, event_id, name, capacity, access_token";

const fullName = (a: { first_name: string | null; last_name: string | null }) =>
  [a.first_name, a.last_name].filter(Boolean).join(" ") || "Uczestnik";

// PostgREST oddaje najwyżej 1000 wierszy na zapytanie (po cichu). Listy i liczniki wejść czytamy
// więc stronami po id (selectAllById) albo liczymy w bazie (count, head) — nigdy z jednego selecta.

/** Odebranie dostępu: id w adresie zapytania, więc paczkami (limit długości URL). */
const REVOKE_CHUNK = 200;

const plCollator = new Intl.Collator("pl");

/** Kolejność po id na końcu: ta sama kolejność osób o tym samym imieniu i nazwisku przy każdym odczycie. */
const byId = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

// ─── Odczyt ──────────────────────────────────────────────────────────────────

export async function getEventAccessLevels(eventId: string): Promise<AccessLevelSummary[]> {
  const db = createAdminClient();
  const { data: levels } = await db
    .from("event_access_levels")
    .select(LEVEL_COLUMNS)
    .eq("event_id", eventId)
    .order("created_at", { ascending: true });
  const list = (levels ?? []) as AccessLevel[];
  if (list.length === 0) return [];

  // Liczniki w bazie (count, head): wejść jest kilka, a uprawnień może być tysiące na wejście.
  const countGrants = async (levelId: string, onlyCheckedIn: boolean): Promise<number> => {
    let q = db
      .from("attendee_access")
      .select("id", { count: "exact", head: true })
      .eq("access_level_id", levelId);
    if (onlyCheckedIn) q = q.not("checked_in_at", "is", null);
    const { count, error } = await q;
    throwIfDbError("access level counts", error);
    return count ?? 0;
  };
  return Promise.all(
    list.map(async (l) => {
      const [granted, checkedIn] = await Promise.all([countGrants(l.id, false), countGrants(l.id, true)]);
      return { ...l, granted, checkedIn };
    }),
  );
}

/** Wejście tego wydarzenia; wywołujący sprawdził już dostęp do wydarzenia. */
export async function getEventAccessLevel(eventId: string, levelId: string): Promise<AccessLevel | null> {
  const { data } = await createAdminClient()
    .from("event_access_levels")
    .select(LEVEL_COLUMNS)
    .eq("id", levelId)
    .eq("event_id", eventId)
    .maybeSingle();
  return (data as AccessLevel | null) ?? null;
}

/**
 * Link obsługi: wejście razem z wydarzeniem albo null, gdy link wyłączony lub nieznany
 * albo wydarzenie usunięte lub zawieszone.
 * cache(): jedno żądanie = jedna weryfikacja tokenu, nawet gdy woła ją kilka miejsc.
 */
export const getAccessLevelByToken = cache(async function (
  token: string,
): Promise<{ level: AccessLevel; event: { id: string; slug: string; name: string } } | null> {
  const db = createAdminClient();
  const { data: level } = await db
    .from("event_access_levels")
    .select(LEVEL_COLUMNS)
    .eq("access_token", token)
    .maybeSingle();
  if (!level) return null;
  const { data: event } = await db
    .from("events")
    .select("id, organization_id, slug, name, deleted_at")
    .eq("id", (level as AccessLevel).event_id)
    .maybeSingle();
  if (!event || !(await isEventOpenForStaff(event))) return null;
  return { level: level as AccessLevel, event: { id: event.id, slug: event.slug, name: event.name } };
});

type GrantRow = {
  id: string;
  attendee_id: string;
  checked_in_at: string | null;
  attendee: { first_name: string | null; last_name: string | null; company: string | null; status: string } | null;
};

/** Osoby z uprawnieniem (zatwierdzone), alfabetycznie; tylko pola potrzebne obsłudze. */
export async function getAccessAttendees(level: AccessLevel): Promise<AccessAttendee[]> {
  const db = createAdminClient();
  const rows = await selectAllById<GrantRow>("access attendees", (after, size) => {
    let q = db
      .from("attendee_access")
      .select("id, attendee_id, checked_in_at, attendee:attendees(first_name, last_name, company, status)")
      .eq("access_level_id", level.id)
      .order("id", { ascending: true })
      .limit(size);
    if (after !== null) q = q.gt("id", after);
    return q as unknown as PromiseLike<{ data: GrantRow[] | null; error: unknown }>;
  });
  return rows
    .filter((r) => r.attendee?.status === "approved")
    .map((r) => ({
      id: r.attendee_id,
      first_name: r.attendee!.first_name,
      last_name: r.attendee!.last_name,
      company: r.attendee!.company,
      redeemed_at: r.checked_in_at,
    }))
    .sort(byName);
}

function byName(
  a: { id?: string; first_name: string | null; last_name: string | null },
  b: { id?: string; first_name: string | null; last_name: string | null },
) {
  return (
    plCollator.compare(a.last_name ?? "", b.last_name ?? "") ||
    plCollator.compare(a.first_name ?? "", b.first_name ?? "") ||
    byId(a.id ?? "", b.id ?? "")
  );
}

/** Wszyscy zatwierdzeni uczestnicy wydarzenia z informacją o uprawnieniu (ekran organizatora). */
export async function getGrantCandidates(level: AccessLevel): Promise<GrantCandidate[]> {
  const db = createAdminClient();
  type Candidate = { id: string; first_name: string | null; last_name: string | null; company: string | null; email: string | null };
  type Grant = { id: string; attendee_id: string; checked_in_at: string | null };
  const [attendees, grants] = await Promise.all([
    selectAllById<Candidate>("grant candidates", (after, size) => {
      let q = db
        .from("attendees")
        .select("id, first_name, last_name, company, email")
        .eq("event_id", level.event_id)
        .eq("status", "approved")
        .order("id", { ascending: true })
        .limit(size);
      if (after !== null) q = q.gt("id", after);
      return q;
    }),
    selectAllById<Grant>("grant candidates access", (after, size) => {
      let q = db
        .from("attendee_access")
        .select("id, attendee_id, checked_in_at")
        .eq("access_level_id", level.id)
        .order("id", { ascending: true })
        .limit(size);
      if (after !== null) q = q.gt("id", after);
      return q;
    }),
  ]);
  const granted = new Map(grants.map((g) => [g.attendee_id, g.checked_in_at]));
  return attendees.sort(byName).map((a) => ({
    ...a,
    granted: granted.has(a.id),
    checked_in_at: granted.get(a.id) ?? null,
  }));
}

/** Nazwy dodatkowych wejść, do których uczestnik ma uprawnienie (panel uczestnika). */
export async function getAttendeeAccessNames(attendeeId: string): Promise<string[]> {
  const { data } = await createAdminClient()
    .from("attendee_access")
    .select("level:event_access_levels(name, created_at)")
    .eq("attendee_id", attendeeId);
  type Row = { level: { name: string; created_at: string } | null };
  return ((data ?? []) as unknown as Row[])
    .map((r) => r.level)
    .filter((l): l is { name: string; created_at: string } => l !== null)
    .sort((a, b) => a.created_at.localeCompare(b.created_at))
    .map((l) => l.name);
}

// ─── Wejście (skan i lista) ──────────────────────────────────────────────────

async function checkIn(
  level: AccessLevel,
  column: "check_in_token" | "id",
  value: string,
  source: CheckedInBy,
): Promise<CheckInResult> {
  const db = createAdminClient();
  const { data: attendee } = await db
    .from("attendees")
    .select("id, first_name, last_name, status")
    .eq("event_id", level.event_id)
    .eq(column, value)
    .maybeSingle();

  if (!attendee) return { ok: false, error: "not_found" };
  if (attendee.status !== "approved") return { ok: false, error: "not_approved" };
  const name = fullName(attendee);

  // Warunek „checked_in_at IS NULL” w samym UPDATE: dwa równoczesne skany zapiszą jedno wejście.
  const { data: updated, error } = await db
    .from("attendee_access")
    .update({ checked_in_at: new Date().toISOString(), checked_in_by: source })
    .eq("access_level_id", level.id)
    .eq("attendee_id", attendee.id)
    .is("checked_in_at", null)
    .select("checked_in_at");
  if (error) throw new Error("Nie udało się zapisać wejścia.");
  // attendeeId i godzina wejścia w wyniku: panel aktualizuje wiersz u siebie, bez przeładowania listy.
  if (updated && updated.length > 0) {
    const checkedInAt = (updated[0] as { checked_in_at: string | null }).checked_in_at;
    return {
      ok: true,
      name,
      alreadyCheckedIn: false,
      attendeeId: attendee.id,
      ...(checkedInAt ? { checkedInAt } : {}),
    };
  }

  const { data: existing } = await db
    .from("attendee_access")
    .select("checked_in_at")
    .eq("access_level_id", level.id)
    .eq("attendee_id", attendee.id)
    .maybeSingle();
  if (!existing) return { ok: false, error: "no_access", name };
  return {
    ok: true,
    name,
    alreadyCheckedIn: true,
    checkedInAt: existing.checked_in_at ?? "",
    attendeeId: attendee.id,
  };
}

export function checkInByQr(level: AccessLevel, checkInToken: string, source: CheckedInBy) {
  return checkIn(level, "check_in_token", checkInToken, source);
}

export function checkInById(level: AccessLevel, attendeeId: string, source: CheckedInBy) {
  return checkIn(level, "id", attendeeId, source);
}

/** Błąd zapisu rzuca: panel pokaże komunikat zamiast udawać, że cofnięcie się udało. */
export async function undoCheckIn(level: AccessLevel, attendeeId: string): Promise<void> {
  const { error } = await createAdminClient()
    .from("attendee_access")
    .update({ checked_in_at: null, checked_in_by: null })
    .eq("access_level_id", level.id)
    .eq("attendee_id", attendeeId);
  if (error) throw new Error("Nie udało się cofnąć wejścia.");
}

/**
 * Stan wejść do synchronizacji paneli między stanowiskami: [id uczestnika, godzina wejścia].
 * Tylko osoby, które weszły (keyset po id, komplet także ponad 1000), minimalne kolumny.
 * Błąd bazy rzuca TransientDbError.
 */
export async function getAccessPresence(level: AccessLevel): Promise<Array<[string, string]>> {
  const db = createAdminClient();
  type Entry = { id: string; attendee_id: string; checked_in_at: string | null };
  const rows = await selectAllById<Entry>("access presence", (after, size) => {
    let q = db
      .from("attendee_access")
      .select("id, attendee_id, checked_in_at")
      .eq("access_level_id", level.id)
      .not("checked_in_at", "is", null)
      .order("id", { ascending: true })
      .limit(size);
    if (after !== null) q = q.gt("id", after);
    return q;
  });
  return rows
    .filter((r): r is Entry & { checked_in_at: string } => r.checked_in_at !== null)
    .map((r) => [r.attendee_id, r.checked_in_at]);
}

// ─── Uprawnienia (tylko organizator) ─────────────────────────────────────────

type GrantRpcResult =
  | { ok: true; granted: number }
  | { ok: false; error: "not_found" }
  | { ok: false; error: "capacity"; remaining: number };

export async function grantAccess(level: AccessLevel, attendeeIds: string[]): Promise<AccessActionResult> {
  const ids = [...new Set(attendeeIds)];
  if (ids.length === 0) return { ok: false, error: "Zaznacz co najmniej jedną osobę." };
  const { data, error } = await createAdminClient().rpc("grant_event_access", {
    p_level_id: level.id,
    p_attendee_ids: ids,
  });
  if (error || !data) return { ok: false, error: "Nie udało się nadać dostępu." };
  const result = data as GrantRpcResult;
  if (result.ok) {
    return { ok: true, message: `Nadano dostęp: ${result.granted} ${pluralPeople(result.granted)}.` };
  }
  if (result.error === "capacity") {
    return {
      ok: false,
      error:
        result.remaining === 0
          ? "Brak wolnych miejsc. Zwiększ limit albo odbierz komuś dostęp."
          : `Wolnych miejsc: ${result.remaining}. Zaznacz mniej osób albo zwiększ limit.`,
    };
  }
  return { ok: false, error: "Nie znaleziono wejścia." };
}

/** Odbiera uprawnienie (miejsce wraca do puli); historia wejścia tej osoby znika razem z nim. */
export async function revokeAccess(level: AccessLevel, attendeeIds: string[]): Promise<AccessActionResult> {
  const ids = [...new Set(attendeeIds)];
  if (ids.length === 0) return { ok: false, error: "Zaznacz co najmniej jedną osobę." };
  const db = createAdminClient();
  // Paczkami: tysiąc id w jednym .in() przekracza limit długości adresu zapytania.
  for (let i = 0; i < ids.length; i += REVOKE_CHUNK) {
    const { error } = await db
      .from("attendee_access")
      .delete()
      .eq("access_level_id", level.id)
      .in("attendee_id", ids.slice(i, i + REVOKE_CHUNK));
    if (error) {
      return {
        ok: false,
        error: i === 0 ? "Nie udało się odebrać dostępu." : "Nie udało się odebrać dostępu wszystkim. Odśwież listę i spróbuj ponownie.",
      };
    }
  }
  return { ok: true };
}

// ─── Zarządzanie wejściami (tylko organizator) ───────────────────────────────

function validateName(rawName: string): { ok: true; name: string } | { ok: false; error: string } {
  const name = rawName.trim();
  if (!name) return { ok: false, error: "Podaj nazwę wejścia." };
  if (name.length > ACCESS_LEVEL_NAME_MAX) {
    return { ok: false, error: `Nazwa może mieć najwyżej ${ACCESS_LEVEL_NAME_MAX} znaków.` };
  }
  return { ok: true, name };
}

export async function createAccessLevel(
  eventId: string,
  rawName: string,
  rawCapacity: string,
): Promise<AccessActionResult> {
  const name = validateName(rawName);
  if (!name.ok) return name;
  const capacity = parseCapacity(rawCapacity);
  if (!capacity.ok) return capacity;
  const { error } = await createAdminClient()
    .from("event_access_levels")
    .insert({ event_id: eventId, name: name.name, capacity: capacity.value });
  return error ? { ok: false, error: "Nie udało się dodać wejścia." } : { ok: true };
}

export async function renameAccessLevel(level: AccessLevel, rawName: string): Promise<AccessActionResult> {
  const name = validateName(rawName);
  if (!name.ok) return name;
  const { error } = await createAdminClient()
    .from("event_access_levels")
    .update({ name: name.name })
    .eq("id", level.id);
  return error ? { ok: false, error: "Nie udało się zmienić nazwy." } : { ok: true };
}

type CapacityRpcResult =
  | { ok: true }
  | { ok: false; error: "not_found" }
  | { ok: false; error: "below_granted"; granted: number };

export async function setAccessCapacity(level: AccessLevel, rawCapacity: string): Promise<AccessActionResult> {
  const capacity = parseCapacity(rawCapacity);
  if (!capacity.ok) return capacity;
  const { data, error } = await createAdminClient().rpc("set_event_access_capacity", {
    p_level_id: level.id,
    p_capacity: capacity.value,
  });
  if (error || !data) return { ok: false, error: "Nie udało się zmienić limitu." };
  const result = data as CapacityRpcResult;
  if (result.ok) return { ok: true };
  if (result.error === "below_granted") {
    return {
      ok: false,
      error: `Dostęp ma już ${result.granted} ${pluralPeople(result.granted)}. Limit nie może być mniejszy.`,
    };
  }
  return { ok: false, error: "Nie znaleziono wejścia." };
}

/** Usuwa tylko wejście, na które nikt jeszcze nie wszedł: wejścia to podstawa raportu frekwencji. */
export async function deleteAccessLevel(level: AccessLevel): Promise<AccessActionResult> {
  const db = createAdminClient();
  const { count } = await db
    .from("attendee_access")
    .select("id", { count: "exact", head: true })
    .eq("access_level_id", level.id)
    .not("checked_in_at", "is", null);
  if (count !== 0) return { ok: false, error: "Nie można usunąć wejścia, na które ktoś już wszedł." };
  const { error } = await db.from("event_access_levels").delete().eq("id", level.id);
  return error ? { ok: false, error: "Nie udało się usunąć wejścia." } : { ok: true };
}

export async function setAccessToken(level: AccessLevel, token: string | null): Promise<void> {
  await createAdminClient().from("event_access_levels").update({ access_token: token }).eq("id", level.id);
}

// ─── Raport ──────────────────────────────────────────────────────────────────

/** CSV listy uprawnionych z godziną wejścia (puste = nie wszedł). */
export async function getAccessReportCsv(level: AccessLevel, timeZone: string): Promise<string> {
  const db = createAdminClient();
  type Row = {
    id: string;
    checked_in_at: string | null;
    attendee: { first_name: string | null; last_name: string | null; company: string | null; email: string | null } | null;
  };
  const all = await selectAllById<Row>("access report", (after, size) => {
    let q = db
      .from("attendee_access")
      .select("id, checked_in_at, attendee:attendees(first_name, last_name, company, email)")
      .eq("access_level_id", level.id)
      .order("id", { ascending: true })
      .limit(size);
    if (after !== null) q = q.gt("id", after);
    return q as unknown as PromiseLike<{ data: Row[] | null; error: unknown }>;
  });
  const rows = all
    .filter((r) => r.attendee)
    .sort((a, b) => byName({ id: a.id, ...a.attendee! }, { id: b.id, ...b.attendee! }));
  const time = new Intl.DateTimeFormat("pl-PL", { timeZone, dateStyle: "short", timeStyle: "short" });
  return toExcelCsv(
    ["Lp.", "Imię i nazwisko", "Firma", "E-mail", "Godzina wejścia"],
    rows.map((r, i) => [
      i + 1,
      fullName(r.attendee!),
      r.attendee!.company ?? "",
      r.attendee!.email ?? "",
      r.checked_in_at ? time.format(new Date(r.checked_in_at)) : "",
    ]),
  );
}
