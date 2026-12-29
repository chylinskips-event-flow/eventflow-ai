import { createAdminClient } from "@/lib/supabase/admin";
import { ACTIVE_REGISTRATION_STATUSES, isActiveEmailConflict } from "@/lib/duplicate-registration";
import { sendAttendeeConfirmationEmail } from "@/lib/email/attendee-confirmation";
import { getLimit } from "@/lib/entitlements";
import type { Event } from "@/lib/events";
import type { GuestRow } from "@/lib/guest-import-core";
import { isMissingPartnerAttendeesSchema } from "@/lib/partner-attendees-core";
import { dedupeById, fetchAllRows } from "@/lib/paginate";

export const TICKET_BATCH_SIZE = 10;
// Resend domyślnie przyjmuje 2 maile na sekundę.
const SEND_PAUSE_MS = 600;
const MAX_EXISTING = 200_000;
// Ile razy próbujemy zapisać partię, gdy równoległa rejestracja zajmie adres z listy.
const MAX_INSERT_ATTEMPTS = 3;
// Lista pominięć przychodzi od klienta (nieudane wysyłki w tym przebiegu) — bezpiecznik rozmiaru.
// Nadmiar najwyżej dostanie jeszcze jedną próbę wysyłki, nic się nie gubi.
const MAX_SKIP_IDS = 10_000;
// PostgREST oddaje najwyżej 1000 wierszy na zapytanie.
const QUEUE_PAGE_MAX = 1000;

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

type QueuedGuest = {
  id: string;
  email: string;
  first_name: string | null;
  qr_code_token: string;
  check_in_token: string;
};

/**
 * Następna partia z kolejki z pominięciem `skip`. Stronami po id: dawniej jedno zapytanie
 * z limit(10 + pominięte) — przy ~990 nieudanych limit 1000 wierszy PostgREST zjadał całą stronę
 * na pominięte i partia była pusta, choć kolejka nie.
 */
async function readTicketBatch(
  db: ReturnType<typeof createAdminClient>,
  eventId: string,
  skip: Set<string>,
): Promise<QueuedGuest[]> {
  const pageSize = Math.min(QUEUE_PAGE_MAX, TICKET_BATCH_SIZE + skip.size);
  const batch: QueuedGuest[] = [];
  let after: string | null = null;
  for (;;) {
    let q = db
      .from("attendees")
      .select("id, email, first_name, qr_code_token, check_in_token")
      .eq("event_id", eventId)
      .eq("status", "approved")
      .not("imported_at", "is", null)
      .is("ticket_sent_at", null)
      .order("id", { ascending: true })
      .limit(pageSize);
    if (after !== null) q = q.gt("id", after);
    const { data, error } = await q;
    if (error) {
      console.error("[guest-import] ticket queue read failed:", error.code ?? "unknown");
      return batch;
    }
    const rows = (data ?? []) as QueuedGuest[];
    for (const row of rows) {
      if (batch.length === TICKET_BATCH_SIZE) return batch;
      if (!skip.has(row.id)) batch.push(row);
    }
    if (batch.length === TICKET_BATCH_SIZE || rows.length < pageSize) return batch;
    after = rows[rows.length - 1].id;
  }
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
  const batch = await readTicketBatch(db, event.id, new Set(skipIds.slice(0, MAX_SKIP_IDS)));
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

type TicketAttendee = {
  email: string | null;
  first_name: string | null;
  status: string;
  qr_code_token: string;
  check_in_token: string | null;
  partner_id?: string | null;
};

const TICKET_COLUMNS = "email, first_name, status, qr_code_token, check_in_token";

/** Osoba do wysyłki biletu; z partner_id, gdy kolumna istnieje (migracja 20261231140000). */
async function readTicketAttendee(eventId: string, attendeeId: string): Promise<TicketAttendee | null> {
  const db = createAdminClient();
  const read = (columns: string) =>
    db.from("attendees").select(columns).eq("id", attendeeId).eq("event_id", eventId).maybeSingle();
  let { data, error } = await read(`${TICKET_COLUMNS}, partner_id`);
  if (error && isMissingPartnerAttendeesSchema(error)) ({ data, error } = await read(TICKET_COLUMNS));
  if (error) console.error("[guest-import] ticket attendee read failed:", error.code ?? "unknown");
  return (data as TicketAttendee | null) ?? null;
}

/** Nazwa partnera osoby z biletem partnera — mail ma wtedy treść „Bilet partnera” i dopisek RODO. */
async function partnerNameFor(eventId: string, partnerId: string | null | undefined): Promise<string | undefined> {
  if (!partnerId) return undefined;
  const { data, error } = await createAdminClient()
    .from("partners")
    .select("name")
    .eq("id", partnerId)
    .eq("event_id", eventId)
    .maybeSingle();
  if (error) console.error("[guest-import] partner name read failed:", error.code ?? "unknown");
  const name = (data as { name?: unknown } | null)?.name;
  return typeof name === "string" && name.trim() ? name : undefined;
}

/**
 * Bilet dla jednej osoby: pierwszy albo ponowny, także dla zapisanych samodzielnie. Osoba partnera
 * dostaje ten sam mail co z panelu partnera (nazwa partnera, informacja o źródle danych).
 */
export async function resendTicket(
  event: Event,
  origin: string,
  attendeeId: string,
): Promise<TicketResendResult> {
  const db = createAdminClient();
  const attendee = await readTicketAttendee(event.id, attendeeId);
  if (!attendee || attendee.status !== "approved" || !attendee.email) {
    return { ok: false, error: "Bilet można wysłać tylko zatwierdzonej osobie z adresem e-mail." };
  }
  const partnerName = await partnerNameFor(event.id, attendee.partner_id);

  try {
    await sendAttendeeConfirmationEmail({
      to: attendee.email,
      firstName: attendee.first_name ?? "",
      event,
      qrCodeToken: attendee.qr_code_token,
      checkInToken: attendee.check_in_token ?? undefined,
      origin,
      templateType: "registration_approved",
      ...(partnerName ? { partnerName } : { attendeeId }),
    });
  } catch (error) {
    console.error("[guest-import] ticket email failed:", error instanceof Error ? error.message : "unknown");
    return { ok: false, error: "Nie udało się wysłać biletu. Spróbuj ponownie." };
  }
  await db.from("attendees").update({ ticket_sent_at: new Date().toISOString() }).eq("id", attendeeId);
  return { ok: true };
}
