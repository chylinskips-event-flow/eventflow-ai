import { cache } from "react";
import { createAdminClient } from "@/lib/supabase/admin";
import type { BadgeLabelResult } from "@/lib/badge-label-core";
import type { LinkInactiveResult } from "@/lib/reception-feedback";
import { isEventOpenForStaff } from "@/lib/staff-link";
import { buildEventApexUrl } from "@/lib/event-url";
import { selectAllById } from "@/lib/paginate";


export type ReceptionAttendee = {
  id: string;
  first_name: string | null;
  last_name: string | null;
  company: string | null;
  checked_in_at: string | null;
};

/**
 * attendeeId i checkedInAt przy sukcesie pozwalają panelowi zaktualizować wiersz lokalnie, bez
 * przeładowania całej listy po każdym skanie (opcjonalne: posiłki i wejścia mogą je pominąć).
 */
export type CheckInResult =
  | { ok: true; name: string; alreadyCheckedIn: false; attendeeId?: string; checkedInAt?: string }
  | { ok: true; name: string; alreadyCheckedIn: true; checkedInAt: string; attendeeId?: string }
  | { ok: false; error: "not_found" | "not_approved" }
  // Tylko dodatkowe wejścia (np. bankiet): uczestnik jest, ale nie ma uprawnienia.
  | { ok: false; error: "no_access"; name: string }
  // Tylko akcje linku obsługi: link wyłączony lub wydarzenie niedostępne.
  | { ok: false; error: "link_inactive" };

/**
 * Stan obecności do synchronizacji między stanowiskami: pary [id uczestnika, godzina wejścia]
 * tylko dla obecnych (brak na liście = nieobecny). Link obsługi może zwrócić link_inactive.
 */
export type ReceptionPresenceResult =
  | { ok: true; present: Array<[string, string]> }
  | LinkInactiveResult;

// ─── Odczyt przez reception_token (bez sesji organizatora) ───────────────────

/**
 * Wydarzenie z linku recepcji albo null: link wyłączony, wydarzenie usunięte lub zawieszone.
 * cache(): jedno żądanie = jedna weryfikacja tokenu, nawet gdy woła ją kilka miejsc.
 */
export const getEventByReceptionToken = cache(async function (
  token: string,
): Promise<{ id: string; organization_id: string; slug: string; name: string } | null> {
  const db = createAdminClient();
  const { data } = await db
    .from("events")
    .select("id, organization_id, slug, name, deleted_at")
    .eq("reception_token", token)
    .maybeSingle();
  if (!data || !(await isEventOpenForStaff(data))) return null;
  return { id: data.id, organization_id: data.organization_id, slug: data.slug, name: data.name };
});

// ─── Listy uczestników (tylko approved, tylko pola recepcji) ─────────────────

const plCollator = new Intl.Collator("pl");

/** Nazwisko, imię (polska kolejność liter), na końcu id — ta sama kolejność przy każdym odczycie. */
function byName(a: ReceptionAttendee, b: ReceptionAttendee): number {
  return (
    plCollator.compare(a.last_name ?? "", b.last_name ?? "") ||
    plCollator.compare(a.first_name ?? "", b.first_name ?? "") ||
    (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)
  );
}

/**
 * Komplet zatwierdzonych: PostgREST oddaje najwyżej 1000 wierszy na zapytanie, więc stronami po id,
 * potem alfabetycznie w JS. Liczniki panelu („X / N przyszło”) liczą się z tej listy, więc musi być
 * pełna. Błąd bazy rzuca TransientDbError — niepełna lista wyglądałaby jak „tej osoby nie ma”.
 */
export async function getReceptionList(
  eventId: string,
): Promise<ReceptionAttendee[]> {
  const db = createAdminClient();
  const rows = await selectAllById<ReceptionAttendee>("reception list", (after, size) => {
    let q = db
      .from("attendees")
      .select("id, first_name, last_name, company, checked_in_at")
      .eq("event_id", eventId)
      .eq("status", "approved")
      .order("id", { ascending: true })
      .limit(size);
    if (after !== null) q = q.gt("id", after);
    return q;
  });
  return rows.sort(byName);
}

/**
 * Obecni (id i godzina wejścia) do synchronizacji paneli między stanowiskami. Tylko wiersze z
 * checked_in_at i dwie kolumny — lekkie nawet przy kilku tysiącach osób. Keyset po id (komplet
 * ponad 1000), błąd bazy rzuca TransientDbError.
 */
export async function getReceptionPresence(eventId: string): Promise<Array<[string, string]>> {
  const db = createAdminClient();
  const rows = await selectAllById<{ id: string; checked_in_at: string }>(
    "reception presence",
    (after, size) => {
      let q = db
        .from("attendees")
        .select("id, checked_in_at")
        .eq("event_id", eventId)
        .eq("status", "approved")
        .not("checked_in_at", "is", null)
        .order("id", { ascending: true })
        .limit(size);
      if (after !== null) q = q.gt("id", after);
      return q;
    },
  );
  return rows.map((r) => [r.id, r.checked_in_at]);
}

// ─── Etykieta identyfikatora (druk na recepcji) ──────────────────────────────

/** Dane etykiety jednej osoby. Wywołujący autoryzuje recepcję i sprawdza funkcję „badges”. */
export async function getBadgeLabel(
  event: { id: string; slug: string; name: string },
  attendeeId: string,
  origin: string,
): Promise<BadgeLabelResult> {
  const { data } = await createAdminClient()
    .from("attendees")
    .select("first_name, last_name, company, contact_code, status")
    .eq("id", attendeeId)
    .eq("event_id", event.id)
    .maybeSingle();
  if (!data || data.status !== "approved") return { ok: false, error: "Nie znaleziono uczestnika." };
  return {
    ok: true,
    label: {
      name: [data.first_name, data.last_name].filter(Boolean).join(" ") || "Uczestnik",
      company: data.company,
      eventName: event.name,
      // Adres z NEXT_PUBLIC_ROOT_DOMAIN albo z adresu żądania (Preview, lokalnie) — nie zawsze produkcja.
      qrUrl: `${buildEventApexUrl(event.slug, origin)}/connect/${data.contact_code}`,
    },
  };
}

// ─── Check-in (QR ze skanera albo przycisk na liście) ────────────────────────

const SAVE_FAILED = "Nie udało się zapisać wejścia. Spróbuj ponownie.";

function displayName(a: { first_name: string | null; last_name: string | null }): string {
  return [a.first_name, a.last_name].filter(Boolean).join(" ") || "Uczestnik";
}

/**
 * Zapis wejścia tylko, gdy uczestnik nie jest jeszcze zameldowany (warunek w UPDATE). Ten sam kod
 * zeskanowany naraz na kilku stanowiskach: tylko pierwsze dostaje „zameldowano”, pozostałe
 * „już zameldowany” z godziną pierwszego wejścia (godzina nie jest nadpisywana).
 */
async function markCheckedIn(
  db: ReturnType<typeof createAdminClient>,
  eventId: string,
  attendeeId: string,
  name: string,
  source: "organizer" | "staff",
): Promise<CheckInResult> {
  const now = new Date().toISOString();
  const { data: updated, error } = await db
    .from("attendees")
    .update({ checked_in_at: now, checked_in_by: source })
    .eq("id", attendeeId)
    .eq("event_id", eventId)
    .is("checked_in_at", null)
    .select("id");
  if (error) throw new Error(SAVE_FAILED);
  if (updated && updated.length > 0) {
    return { ok: true, name, alreadyCheckedIn: false, attendeeId, checkedInAt: now };
  }

  const { data: current } = await db
    .from("attendees")
    .select("checked_in_at")
    .eq("id", attendeeId)
    .eq("event_id", eventId)
    .maybeSingle();
  if (current?.checked_in_at) {
    return { ok: true, name, alreadyCheckedIn: true, checkedInAt: current.checked_in_at, attendeeId };
  }
  // Wejście cofnięte w międzyczasie albo uczestnik usunięty: brak zapisu, zgłaszamy jak brak osoby.
  return { ok: false, error: "not_found" };
}

/**
 * Szybka ścieżka: warunkowy UPDATE (zatwierdzony, jeszcze niezameldowany) od razu zwraca osobę —
 * udany skan to jedna podróż do bazy. Gdy nic nie zapisano, odczyt rozróżnia brak osoby,
 * niezatwierdzonego i „już zameldowany” (z godziną pierwszego wejścia).
 */
async function checkIn(
  eventId: string,
  column: "check_in_token" | "id",
  value: string,
  source: "organizer" | "staff",
): Promise<CheckInResult> {
  const db = createAdminClient();
  const now = new Date().toISOString();

  const { data: updated, error } = await db
    .from("attendees")
    .update({ checked_in_at: now, checked_in_by: source })
    .eq("event_id", eventId)
    .eq(column, value)
    .eq("status", "approved")
    .is("checked_in_at", null)
    .select("id, first_name, last_name, checked_in_at");
  if (error) throw new Error(SAVE_FAILED);
  const hit = updated?.[0];
  if (hit) {
    return {
      ok: true,
      name: displayName(hit),
      alreadyCheckedIn: false,
      attendeeId: hit.id,
      checkedInAt: hit.checked_in_at ?? now,
    };
  }

  const { data: attendee, error: readError } = await db
    .from("attendees")
    .select("id, first_name, last_name, status, checked_in_at")
    .eq("event_id", eventId)
    .eq(column, value)
    .maybeSingle();
  // Błąd odczytu to nie „nie ma takiej osoby” — panel pokaże „spróbuj ponownie”.
  if (readError) throw new Error(SAVE_FAILED);

  if (!attendee) return { ok: false, error: "not_found" };
  if (attendee.status !== "approved") return { ok: false, error: "not_approved" };

  const name = displayName(attendee);
  if (attendee.checked_in_at) {
    return {
      ok: true,
      name,
      alreadyCheckedIn: true,
      checkedInAt: attendee.checked_in_at,
      attendeeId: attendee.id,
    };
  }

  // Wejście cofnięte między zapisem a odczytem: jeszcze jedna próba z tym samym warunkiem.
  return markCheckedIn(db, eventId, attendee.id, name, source);
}

/** Check-in po kodzie QR (check_in_token ze skanera). */
export async function checkInByQr(
  eventId: string,
  checkInToken: string,
  source: "organizer" | "staff",
): Promise<CheckInResult> {
  return checkIn(eventId, "check_in_token", checkInToken, source);
}

/** Check-in po id uczestnika (przycisk na liście). */
export async function checkInById(
  eventId: string,
  attendeeId: string,
  source: "organizer" | "staff",
): Promise<CheckInResult> {
  return checkIn(eventId, "id", attendeeId, source);
}

// ─── Cofanie check-in ────────────────────────────────────────────────────────

/** Błąd zapisu rzuca — panel pokaże „Nie udało się zapisać zmiany” zamiast udawać sukces. */
export async function undoCheckIn(
  eventId: string,
  attendeeId: string,
): Promise<void> {
  const db = createAdminClient();
  const { error } = await db
    .from("attendees")
    .update({ checked_in_at: null, checked_in_by: null })
    .eq("id", attendeeId)
    .eq("event_id", eventId);
  if (error) throw new Error("Nie udało się cofnąć wejścia. Spróbuj ponownie.");
}

// ─── Zarządzanie reception_token (tylko przez organizatora) ─────────────────

export async function generateReceptionToken(
  eventId: string,
): Promise<string> {
  const db = createAdminClient();
  const token = crypto.randomUUID();
  await db
    .from("events")
    .update({ reception_token: token })
    .eq("id", eventId);
  return token;
}

export async function revokeReceptionToken(eventId: string): Promise<void> {
  const db = createAdminClient();
  await db
    .from("events")
    .update({ reception_token: null })
    .eq("id", eventId);
}
