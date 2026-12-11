import { createAdminClient } from "@/lib/supabase/admin";
import { ACTIVE_REGISTRATION_STATUSES, isActiveEmailConflict } from "@/lib/duplicate-registration";
import { sendAttendeeConfirmationEmail } from "@/lib/email/attendee-confirmation";
import { getLimit } from "@/lib/entitlements";
import type { Event } from "@/lib/events";
import type { GuestRow } from "@/lib/guest-import-core";
import { dedupeById, fetchAllRows } from "@/lib/paginate";

export const TICKET_BATCH_SIZE = 10;
// Resend domyślnie przyjmuje 2 maile na sekundę.
const SEND_PAUSE_MS = 600;
const MAX_EXISTING = 200_000;
// Ile razy próbujemy zapisać partię, gdy równoległa rejestracja zajmie adres z listy.
const MAX_INSERT_ATTEMPTS = 3;

/**
 * Powód porażki importu (dla API, bez dopasowywania treści komunikatu):
 * read — nie udało się odczytać listy uczestników, limit — limit planu,
 * conflict — adresy wciąż zajmowane przez równoległe rejestracje mimo ponowień,
 * insert — inny błąd zapisu. Opcjonalny, bo akcje serwera zwracają ten typ też dla
 * własnych błędów (np. brak dostępu do wydarzenia).
 */
export type GuestImportFailure = "read" | "limit" | "conflict" | "insert";

export type GuestImportResult =
  | { ok: true; added: number; skipped: number }
  | { ok: false; error: string; reason?: GuestImportFailure };

export type TicketBatchResult = { sent: number; failed: string[]; remaining: number };

export type TicketResendResult = { ok: true } | { ok: false; error: string };

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

const READ_ERROR = "Nie udało się sprawdzić listy uczestników.";
const INSERT_ERROR = "Nie udało się dodać gości. Nikt nie został zapisany.";

const normalizeEmail = (email: string | null | undefined) => email?.trim().toLowerCase();

/** Aktywne (pending/approved) adresy w wydarzeniu, znormalizowane; null — błąd odczytu. */
async function readActiveEmails(
  db: ReturnType<typeof createAdminClient>,
  eventId: string,
): Promise<{ taken: Set<string | undefined>; count: number } | null> {
  // Komplet stronami: PostgREST oddaje najwyżej 1000 wierszy na zapytanie, a adres spoza
  // pierwszej strony blokowałby cały import (konflikt na indeksie przy każdej próbie).
  const { data, error } = await fetchAllRows<{ id: string; email: string | null }>(
    (from, to) =>
      db
        .from("attendees")
        .select("id, email")
        .eq("event_id", eventId)
        .in("status", [...ACTIVE_REGISTRATION_STATUSES])
        .order("id")
        .range(from, to),
    { maxRows: MAX_EXISTING },
  );
  if (error) return null;
  const rows = dedupeById(data);
  return { taken: new Set(rows.map((a) => normalizeEmail(a.email))), count: rows.length };
}

/**
 * Dodaje gości jako zatwierdzonych. Adres już zapisany na to wydarzenie jest pomijany, więc
 * ponowny import tej samej listy nic nie dubluje. Gość nie wyraził zgód, dlatego
 * gdpr_consent_at zostaje puste, a profil nie pojawia się w networkingu.
 *
 * Partia idzie jednym insertem. Gdy w międzyczasie ktoś zarejestruje się adresem z listy,
 * unikalny indeks odrzuca całą partię (23505) — wtedy czytamy aktywne adresy ponownie,
 * usuwamy z partii zajęte (liczą się jako pominięte) i ponawiamy, najwyżej
 * MAX_INSERT_ATTEMPTS prób zapisu.
 */
export async function importGuests(
  event: { id: string; organization_id: string },
  guests: GuestRow[],
): Promise<GuestImportResult> {
  const db = createAdminClient();
  const existing = await readActiveEmails(db, event.id);
  if (!existing) return { ok: false, error: READ_ERROR, reason: "read" };

  let fresh = guests.filter((g) => !existing.taken.has(normalizeEmail(g.email)));
  if (fresh.length === 0) return { ok: true, added: 0, skipped: guests.length };

  const limit = await getLimit(event.organization_id, "max_attendees_per_event");
  if (limit != null && existing.count + fresh.length > limit) {
    return { ok: false, error: `Import przekroczyłby limit ${limit} uczestników w Twoim planie.`, reason: "limit" };
  }

  const now = new Date().toISOString();
  for (let attempt = 1; ; attempt++) {
    const { error } = await db.from("attendees").insert(
      fresh.map((g) => ({
        event_id: event.id,
        first_name: g.firstName,
        last_name: g.lastName,
        email: g.email,
        company: g.company,
        job_title: g.jobTitle,
        status: "approved" as const,
        networking_visible: false,
        imported_at: now,
      })),
    );
    if (!error) return { ok: true, added: fresh.length, skipped: guests.length - fresh.length };
    // error.details zawiera adres e-mail — w logach tylko kod błędu.
    if (!isActiveEmailConflict(error)) {
      console.error("[guest-import] insert failed:", error.code ?? "unknown");
      return { ok: false, error: INSERT_ERROR, reason: "insert" };
    }
    if (attempt >= MAX_INSERT_ATTEMPTS) {
      console.error("[guest-import] active email conflict persists after retries:", error.code);
      return { ok: false, error: INSERT_ERROR, reason: "conflict" };
    }

    // Równoległa rejestracja zajęła adres z partii: odrzucamy zajęte i próbujemy ponownie.
    const current = await readActiveEmails(db, event.id);
    if (!current) return { ok: false, error: READ_ERROR, reason: "read" };
    fresh = fresh.filter((g) => !current.taken.has(normalizeEmail(g.email)));
    if (fresh.length === 0) return { ok: true, added: 0, skipped: guests.length };
  }
}

/** Liczba zaimportowanych gości, którzy czekają na bilet. */
export async function countTicketQueue(eventId: string): Promise<number> {
  const { count } = await createAdminClient()
    .from("attendees")
    .select("id", { count: "exact", head: true })
    .eq("event_id", eventId)
    .eq("status", "approved")
    .not("imported_at", "is", null)
    .is("ticket_sent_at", null);
  return count ?? 0;
}

/**
 * Jedna partia wysyłki. Wiersz jest zajmowany przed wysyłką (warunek ticket_sent_at IS NULL),
 * więc druga karta z tym samym przyciskiem nie wyśle biletu podwójnie. Po błędzie zajęcie jest
 * zwalniane, a osoba wraca do kolejki; `skipIds` chroni przed ponawianiem w tym samym przebiegu.
 */
export async function sendTicketBatch(
  event: Event,
  origin: string,
  skipIds: string[],
): Promise<TicketBatchResult> {
  const db = createAdminClient();
  const { data } = await db
    .from("attendees")
    .select("id, email, first_name, qr_code_token, check_in_token")
    .eq("event_id", event.id)
    .eq("status", "approved")
    .not("imported_at", "is", null)
    .is("ticket_sent_at", null)
    .order("created_at", { ascending: true })
    .limit(TICKET_BATCH_SIZE + skipIds.length);

  const batch = (data ?? []).filter((a) => !skipIds.includes(a.id)).slice(0, TICKET_BATCH_SIZE);
  const failed: string[] = [];
  let sent = 0;

  for (const [i, guest] of batch.entries()) {
    if (i > 0) await wait(SEND_PAUSE_MS);
    const { data: claimed } = await db
      .from("attendees")
      .update({ ticket_sent_at: new Date().toISOString() })
      .eq("id", guest.id)
      .is("ticket_sent_at", null)
      .select("id");
    if (!claimed?.length) continue;

    try {
      await sendAttendeeConfirmationEmail({
        to: guest.email,
        firstName: guest.first_name ?? "",
        event,
        qrCodeToken: guest.qr_code_token,
        checkInToken: guest.check_in_token,
        origin,
        templateType: "registration_approved",
      });
      sent++;
    } catch (error) {
      console.error("[guest-import] ticket email failed:", error instanceof Error ? error.message : "unknown");
      await db.from("attendees").update({ ticket_sent_at: null }).eq("id", guest.id);
      failed.push(guest.id);
    }
  }

  return { sent, failed, remaining: await countTicketQueue(event.id) };
}

/** Bilet dla jednej osoby: pierwszy albo ponowny, także dla zapisanych samodzielnie. */
export async function resendTicket(
  event: Event,
  origin: string,
  attendeeId: string,
): Promise<TicketResendResult> {
  const db = createAdminClient();
  const { data: attendee } = await db
    .from("attendees")
    .select("email, first_name, status, qr_code_token, check_in_token")
    .eq("id", attendeeId)
    .eq("event_id", event.id)
    .maybeSingle();
  if (!attendee || attendee.status !== "approved" || !attendee.email) {
    return { ok: false, error: "Bilet można wysłać tylko zatwierdzonej osobie z adresem e-mail." };
  }

  try {
    await sendAttendeeConfirmationEmail({
      to: attendee.email,
      firstName: attendee.first_name ?? "",
      event,
      qrCodeToken: attendee.qr_code_token,
      checkInToken: attendee.check_in_token,
      origin,
      templateType: "registration_approved",
    });
  } catch (error) {
    console.error("[guest-import] ticket email failed:", error instanceof Error ? error.message : "unknown");
    return { ok: false, error: "Nie udało się wysłać biletu. Spróbuj ponownie." };
  }
  await db.from("attendees").update({ ticket_sent_at: new Date().toISOString() }).eq("id", attendeeId);
  return { ok: true };
}
