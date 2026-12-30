import { createHash, randomUUID } from "node:crypto";
import { after } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import type { Event } from "@/lib/events";
import { isMissingDbFunction, isTransientDbError, TransientDbError } from "@/lib/db-errors";
import { isRetryableEmailError } from "@/lib/email/send";
import {
  sendAttendeeConfirmationEmail,
  sendAttendeePendingApprovalEmail,
  sendAttendeeRejectedEmail,
} from "@/lib/email/attendee-confirmation";
import { deliverInvoiceRequestEmail } from "@/lib/email/invoice-request";
import { deliverAttendeeCancelledEmail } from "@/lib/email/attendee-cancelled";

// Kolejka maili do uczestników (tabela email_outbox, migracja 20261227100000).
//
// Akcja (rejestracja, bilet darmowy, webhook P24, zatwierdzenie/odrzucenie) zapisuje wiersz
// i odpowiada od razu — bez czekania na Resend. Wysyłka idzie po odpowiedzi (after()).
// Błąd przejściowy (429, 5xx, sieć) zostawia wiersz do ponowienia z rosnącym odstępem;
// zaległe dosyła kolejna wysyłka (oportunistycznie), cron dzienny i ręczny /api/cron/email-outbox.
// Przed wgraniem migracji (brak tabeli) mail idzie po odpowiedzi bez zapisu — jak dotąd, ale z ponowieniami.
//
// Do organizatora: prośba o fakturę za opłacone zamówienie (order_invoice_request, migracja
// 20261231150000) — payload {orderId, origin}, adres organizatora i dane zamówienia czytane przy wysyłce.
//
// Odwołanie rezerwacji przez uczestnika: attendee_cancelled (migracja 20261231160000).
//
// W wierszu nie ma gotowej treści: szablon, logo, QR i branding liczymy w chwili wysyłki.
// W logach tylko kody błędów — nigdy adresy ani treść.

const TABLE = "email_outbox";

type AttendeeOutboxKind = "attendee_confirmation" | "attendee_pending" | "attendee_rejected" | "attendee_cancelled";
export type OutboxKind = AttendeeOutboxKind | "order_invoice_request";

export type AttendeeEmailJob = {
  kind: AttendeeOutboxKind;
  eventId: string;
  attendeeId: string;
  to: string;
  firstName: string;
  templateType?: "registration_confirmed" | "registration_approved";
  origin: string;
  /** Bilet partnera: nazwa partnera, który zgłosił osobę (informacja w treści maila, RODO). */
  partnerName?: string;
  /** Po udanej wysyłce ustaw attendees.ticket_sent_at (bilety partnera: „kiedy wysłano bilet”). */
  markTicketSent?: boolean;
};

type OutboxPayload = {
  orderId?: unknown;
  to?: unknown;
  firstName?: unknown;
  templateType?: unknown;
  origin?: unknown;
  partnerName?: unknown;
  markTicketSent?: unknown;
};

type OutboxRow = {
  id: string;
  kind: OutboxKind;
  event_id: string;
  attendee_id: string | null;
  payload: OutboxPayload | null;
  attempts: number;
  /** Token zajęcia z claim_email_outbox — wiersz kończy tylko przebieg z tym tokenem. */
  claim_id: string | null;
};

export type OutboxRunResult = { sent: number; failed: number; retried: number };

/** Po tylu próbach (licząc bieżącą) błąd przejściowy staje się trwałym ('failed'). */
export const OUTBOX_MAX_ATTEMPTS = 6;
/** Odstęp przed kolejną próbą po n-tej nieudanej: 1 min, 5 min, 15 min, 1 h, 3 h. */
const BACKOFF_MINUTES = [1, 5, 15, 60, 180];
/**
 * Najdłuższa wysyłka jednego wiersza: 3 żądania do Resend po 10 s, 2 odstępy do 5 s i odczyty z bazy.
 * Blokada w claim_email_outbox (5 min) musi być od niej dłuższa, a budżet + ta wartość —
 * krótszy od maxDuration trasy wywołującej processOutbox.
 */
export const OUTBOX_MAX_ROW_MS = 45_000;
/**
 * Domyślny budżet przebiegu (np. w after()): po nim nie zajmujemy kolejnych wierszy.
 * Rozpoczęty wiersz może trwać jeszcze do OUTBOX_MAX_ROW_MS.
 */
const DEFAULT_BUDGET_MS = 10_000;
const SENT_RETENTION_DAYS = 7;
const FAILED_RETENTION_DAYS = 30;

export function outboxBackoffMs(attempts: number): number {
  const i = Math.min(Math.max(attempts, 1), BACKOFF_MINUTES.length) - 1;
  return BACKOFF_MINUTES[i] * 60_000;
}

/** Kod błędu do logu i last_error — bez komunikatu (mógłby zawierać dane). */
function errorCode(error: unknown): string {
  if (error && typeof error === "object") {
    const code = (error as { code?: unknown }).code;
    if (typeof code === "string" && code) return code.slice(0, 100);
    const name = (error as { name?: unknown }).name;
    if (typeof name === "string" && name) return name.slice(0, 100);
  }
  return "unknown";
}

function isMissingTable(error: { code?: string | null } | null | undefined): boolean {
  return error?.code === "42P01" || error?.code === "PGRST205";
}

// ── Planowanie zadań po odpowiedzi ────────────────────────────────────────────────────────

type Scheduler = (task: () => Promise<void>) => void;

const defaultScheduler: Scheduler = (task) => {
  try {
    after(task);
  } catch {
    // Poza kontekstem żądania (skrypt, test) after() rzuca — uruchom bez czekania.
    void task();
  }
};

let scheduler: Scheduler = defaultScheduler;

/** Tylko dla testów: podmiana after() (null przywraca domyślne). */
export function __setOutboxSchedulerForTests(fn: Scheduler | null): void {
  scheduler = fn ?? defaultScheduler;
}

/** Zadanie po odpowiedzi; jego błąd nigdy nie wychodzi poza log. */
function scheduleAfter(label: string, task: () => Promise<unknown>): void {
  const safe = async () => {
    try {
      await task();
    } catch (error) {
      console.error(`[outbox] ${label} failed:`, errorCode(error));
    }
  };
  try {
    scheduler(safe);
  } catch (error) {
    console.error(`[outbox] schedule ${label} failed:`, errorCode(error));
  }
}

// ── Wysyłka jednego maila ─────────────────────────────────────────────────────────────────

type DeliveryOutcome = { status: "sent" } | { status: "cancelled"; reason: string };

const REQUIRED_STATUS: Record<Exclude<AttendeeOutboxKind, "attendee_cancelled">, string> = {
  attendee_confirmation: "approved",
  attendee_pending: "pending",
  attendee_rejected: "rejected",
};

/**
 * Odczytuje uczestnika i wydarzenie, sprawdza, czy mail jest nadal aktualny (status uczestnika
 * zgodny z rodzajem maila), i wysyła. Błąd odczytu z bazy → TransientDbError (do ponowienia).
 */
async function deliver(
  job: Omit<AttendeeEmailJob, "attendeeId"> & { attendeeId: string | null },
  idempotencyKey?: string,
): Promise<DeliveryOutcome> {
  if (!job.attendeeId) return { status: "cancelled", reason: "no_attendee" };
  // Odwołanie przez uczestnika: własne odczyty (cancelled_at, zaakceptowane warunki).
  if (job.kind === "attendee_cancelled") {
    return deliverAttendeeCancelledEmail(
      { eventId: job.eventId, attendeeId: job.attendeeId, to: job.to, firstName: job.firstName },
      idempotencyKey,
    );
  }
  const admin = createAdminClient();

  const { data: attendee, error: attendeeError } = await admin
    .from("attendees")
    .select("email, first_name, status, qr_code_token, check_in_token, event_id")
    .eq("id", job.attendeeId)
    .maybeSingle();
  if (attendeeError) throw new TransientDbError("outbox attendee", attendeeError.code);
  if (!attendee) return { status: "cancelled", reason: "attendee_deleted" };
  if (attendee.event_id !== job.eventId) return { status: "cancelled", reason: "event_mismatch" };
  if (attendee.status !== REQUIRED_STATUS[job.kind]) return { status: "cancelled", reason: "status_changed" };

  const { data: event, error: eventError } = await admin
    .from("events")
    .select("*")
    .eq("id", job.eventId)
    .maybeSingle();
  if (eventError) throw new TransientDbError("outbox event", eventError.code);
  if (!event) return { status: "cancelled", reason: "event_deleted" };

  const base = { to: job.to, firstName: job.firstName, event: event as Event, idempotencyKey };
  if (job.kind === "attendee_confirmation") {
    await sendAttendeeConfirmationEmail({
      ...base,
      qrCodeToken: attendee.qr_code_token,
      checkInToken: attendee.check_in_token ?? undefined,
      origin: job.origin,
      templateType: job.templateType,
      partnerName: job.partnerName,
      attendeeId: job.attendeeId,
    });
    if (job.markTicketSent) {
      const { error } = await admin
        .from("attendees")
        .update({ ticket_sent_at: new Date().toISOString() })
        .eq("id", job.attendeeId);
      // Mail już wyszedł — błąd znacznika tylko w logu (bez ponowienia wysyłki).
      if (error) console.error(`[outbox] ticket_sent_at update failed (${errorCode(error)})`);
    }
  } else if (job.kind === "attendee_pending") {
    await sendAttendeePendingApprovalEmail({
      ...base,
      // Bez adresu strony (origin) nie da się zbudować linku do odwołania — wtedy mail jak dotąd.
      ...(job.origin
        ? { registration: { attendeeId: job.attendeeId, qrCodeToken: attendee.qr_code_token, origin: job.origin } }
        : {}),
    });
  } else {
    await sendAttendeeRejectedEmail(base);
  }
  return { status: "sent" };
}

// ── Kolejkowanie ──────────────────────────────────────────────────────────────────────────

/**
 * Kolejkuje mail do uczestnika i planuje wysyłkę po odpowiedzi. NIGDY nie rzuca — przepływ
 * rejestracji/płatności nie może się zatrzymać na mailu. Bez tabeli (migracja niewgrana)
 * albo przy błędzie zapisu: wysyłka po odpowiedzi bez zapisu (z ponowieniami z send.ts).
 */
export async function queueAttendeeEmail(job: AttendeeEmailJob): Promise<void> {
  // id nadajemy sami: błąd zwrócony klientowi nie wyklucza, że zapis się udał — wtedy zapasowa
  // wysyłka i późniejsza z kolejki mają ten sam klucz idempotencji (outbox/<id>), Resend nie zdubluje maila.
  const id = randomUUID();
  try {
    const payload = {
      to: job.to,
      firstName: job.firstName,
      origin: job.origin,
      ...(job.templateType ? { templateType: job.templateType } : {}),
      ...(job.partnerName ? { partnerName: job.partnerName } : {}),
      ...(job.markTicketSent ? { markTicketSent: true } : {}),
    };
    const { error } = await createAdminClient()
      .from(TABLE)
      .insert({ id, kind: job.kind, event_id: job.eventId, attendee_id: job.attendeeId, payload });
    if (!error) {
      scheduleAfter("process", async () => {
        await processOutbox({ id });
        // Przy okazji: zaległe (po błędach przejściowych) — bez osobnego częstego crona.
        await processOutbox({ limit: 5 });
      });
      return;
    }
    if (isMissingTable(error)) console.warn(`[outbox] table missing (${error?.code}) — direct send`);
    else console.error(`[outbox] insert failed (${errorCode(error)}) — direct send`);
  } catch (error) {
    console.error(`[outbox] insert threw (${errorCode(error)}) — direct send`);
  }
  scheduleAfter("direct send", async () => {
    const outcome = await deliver(job, `outbox/${id}`);
    if (outcome.status === "cancelled") console.warn(`[outbox] direct send skipped: ${outcome.reason}`);
  });
}

/**
 * Stały identyfikator wiersza prośby o fakturę dla zamówienia (UUID z skrótu SHA-256): drugi zapis
 * dla tego samego zamówienia (ponowiony webhook) wpada na klucz główny, a zapasowa wysyłka bez
 * kolejki ma ten sam klucz idempotencji Resend (outbox/<id>) — organizator dostaje jeden mail.
 */
export function invoiceRequestOutboxId(orderId: string): string {
  const h = createHash("sha256").update(`order_invoice_request:${orderId}`).digest("hex");
  const variant = ((parseInt(h[16], 16) & 0x3) | 0x8).toString(16);
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-5${h.slice(13, 16)}-${variant}${h.slice(17, 20)}-${h.slice(20, 32)}`;
}

export type InvoiceRequestEmailJob = { eventId: string; orderId: string; origin: string };

/**
 * Kolejkuje mail do organizatora o prośbie o fakturę (raz na zamówienie) i planuje wysyłkę po
 * odpowiedzi. NIGDY nie rzuca. Wiersz już istnieje (23505) → nic nie robimy. Bez tabeli albo bez
 * rodzaju w CHECK (migracja 20261231150000 niewgrana) → wysyłka po odpowiedzi bez zapisu.
 */
export async function queueInvoiceRequestEmail(job: InvoiceRequestEmailJob): Promise<void> {
  const id = invoiceRequestOutboxId(job.orderId);
  try {
    const { error } = await createAdminClient()
      .from(TABLE)
      .insert({
        id,
        kind: "order_invoice_request",
        event_id: job.eventId,
        attendee_id: null,
        payload: { orderId: job.orderId, origin: job.origin },
      });
    if (!error) {
      scheduleAfter("process", async () => {
        await processOutbox({ id });
      });
      return;
    }
    if (error.code === "23505") return; // już w kolejce (ponowione powiadomienie)
    if (isMissingTable(error)) console.warn(`[outbox] table missing (${error.code}) — direct send`);
    else console.error(`[outbox] invoice insert failed (${errorCode(error)}) — direct send`);
  } catch (error) {
    console.error(`[outbox] invoice insert threw (${errorCode(error)}) — direct send`);
  }
  scheduleAfter("direct send", async () => {
    const outcome = await deliverInvoiceRequestEmail(job, `outbox/${id}`);
    if (outcome.status === "cancelled") console.warn(`[outbox] direct send skipped: ${outcome.reason}`);
  });
}

// ── Przetwarzanie kolejki ─────────────────────────────────────────────────────────────────

/** Zakończenie wiersza tylko przez przebieg, który go zajął (claim_id) — przejęty wiersz zostaje nietknięty. */
async function finishRow(row: OutboxRow, patch: Record<string, unknown>): Promise<void> {
  if (!row.claim_id) {
    console.error("[outbox] row update skipped (no_claim_id)");
    return;
  }
  const { error } = await createAdminClient()
    .from(TABLE)
    .update(patch)
    .eq("id", row.id)
    .eq("status", "sending")
    .eq("claim_id", row.claim_id);
  if (error) console.error(`[outbox] row update failed (${errorCode(error)})`);
}

async function claim(id: string | undefined, limit: number): Promise<{ rows: OutboxRow[]; stop: boolean }> {
  const { data, error } = await createAdminClient().rpc("claim_email_outbox", {
    p_id: id ?? null,
    p_limit: limit,
  });
  if (error) {
    if (isMissingDbFunction(error)) console.warn(`[outbox] claim function missing (${error.code})`);
    else console.error(`[outbox] claim failed (${errorCode(error)})`);
    return { rows: [], stop: true };
  }
  return { rows: (data ?? []) as OutboxRow[], stop: false };
}

async function processRow(row: OutboxRow, result: OutboxRunResult): Promise<void> {
  // Wiersz przejęty po zawieszonym przebiegu ponad limit prób: kończymy bez kolejnej wysyłki.
  if (row.attempts > OUTBOX_MAX_ATTEMPTS) {
    result.failed++;
    await finishRow(row, { status: "failed", locked_until: null, last_error: "max_attempts" });
    return;
  }
  const payload = row.payload ?? {};
  const to = typeof payload.to === "string" ? payload.to.trim() : "";
  const origin = typeof payload.origin === "string" ? payload.origin : "";
  if (row.kind === "order_invoice_request") {
    await processInvoiceRow(row, payload, origin, result);
    return;
  }
  if (!to || (row.kind === "attendee_confirmation" && !origin)) {
    result.failed++;
    await finishRow(row, { status: "failed", locked_until: null, last_error: "invalid_payload" });
    return;
  }
  const templateType =
    payload.templateType === "registration_approved" || payload.templateType === "registration_confirmed"
      ? payload.templateType
      : undefined;

  try {
    const outcome = await deliver(
      {
        kind: row.kind,
        eventId: row.event_id,
        attendeeId: row.attendee_id,
        to,
        firstName: typeof payload.firstName === "string" ? payload.firstName : "",
        templateType,
        origin,
        partnerName: typeof payload.partnerName === "string" && payload.partnerName ? payload.partnerName : undefined,
        markTicketSent: payload.markTicketSent === true,
      },
      `outbox/${row.id}`,
    );
    if (outcome.status === "cancelled") {
      await finishRow(row, { status: "cancelled", locked_until: null, last_error: outcome.reason });
      return;
    }
    result.sent++;
    await finishRow(row, {
      status: "sent",
      sent_at: new Date().toISOString(),
      locked_until: null,
      last_error: null,
    });
  } catch (error) {
    await finishFailedRow(row, error, result);
  }
}

/** Wiersz prośby o fakturę: adres organizatora ustalany przy wysyłce, payload {orderId, origin}. */
async function processInvoiceRow(row: OutboxRow, payload: OutboxPayload, origin: string, result: OutboxRunResult): Promise<void> {
  const orderId = typeof payload.orderId === "string" ? payload.orderId : "";
  if (!orderId || !origin) {
    result.failed++;
    await finishRow(row, { status: "failed", locked_until: null, last_error: "invalid_payload" });
    return;
  }
  try {
    const outcome = await deliverInvoiceRequestEmail({ orderId, eventId: row.event_id, origin }, `outbox/${row.id}`);
    if (outcome.status === "cancelled") {
      await finishRow(row, { status: "cancelled", locked_until: null, last_error: outcome.reason });
      return;
    }
    result.sent++;
    await finishRow(row, { status: "sent", sent_at: new Date().toISOString(), locked_until: null, last_error: null });
  } catch (error) {
    await finishFailedRow(row, error, result);
  }
}

/** Błąd wysyłki: przejściowy → ponowienie z rosnącym odstępem (do limitu prób), inny → 'failed'. */
async function finishFailedRow(row: OutboxRow, error: unknown, result: OutboxRunResult): Promise<void> {
  const code = errorCode(error);
  const transient = isRetryableEmailError(error) || isTransientDbError(error);
  if (transient && row.attempts < OUTBOX_MAX_ATTEMPTS) {
    result.retried++;
    console.warn(`[outbox] send failed, retry later (${code}, attempt ${row.attempts})`);
    await finishRow(row, {
      status: "pending",
      next_attempt_at: new Date(Date.now() + outboxBackoffMs(row.attempts)).toISOString(),
      locked_until: null,
      last_error: code,
    });
    return;
  }
  result.failed++;
  console.error(`[outbox] send failed permanently (${code}, attempt ${row.attempts})`);
  await finishRow(row, { status: "failed", locked_until: null, last_error: code });
}

/**
 * Wysyła maile z kolejki: jeden wskazany (id) albo do `limit` zaległych. Zajmuje po jednym wierszu
 * tuż przed wysyłką (claim_email_outbox, SKIP LOCKED — równoległe przebiegi się nie dublują;
 * blokada 5 min > OUTBOX_MAX_ROW_MS) i kończy, gdy kolejka jest pusta, osiągnięto limit albo minął
 * budżet czasu (nowe wiersze nie są już zajmowane; rozpoczęty trwa do OUTBOX_MAX_ROW_MS).
 * Brak funkcji SQL → zera.
 */
export async function processOutbox(
  opts: { id?: string; limit?: number; budgetMs?: number } = {},
): Promise<OutboxRunResult> {
  const result: OutboxRunResult = { sent: 0, failed: 0, retried: 0 };
  const limit = opts.id ? 1 : Math.min(Math.max(Math.floor(opts.limit ?? 5), 1), 50);
  const deadline = Date.now() + (opts.budgetMs ?? DEFAULT_BUDGET_MS);
  let remaining = limit;
  while (remaining > 0 && Date.now() < deadline) {
    // Jeden wiersz na claim, tuż przed wysyłką — żaden zajęty wiersz nie czeka w kolejce przebiegu,
    // więc jego blokada nie wygaśnie przed wysyłką (inny przebieg go nie przejmie).
    const { rows, stop } = await claim(opts.id, 1);
    const [row] = rows;
    if (stop || !row) break;
    // Bez znacznika zajęcia wyniku nie da się zapisać (stara wersja funkcji SQL) — nie wysyłamy,
    // inaczej wiersz wracałby po każdej blokadzie i mail szedłby w kółko.
    if (!row.claim_id) {
      console.error("[outbox] claim without claim_id, stopping");
      break;
    }
    await processRow(row, result);
    remaining--;
    if (opts.id) break;
  }
  return result;
}

/** Sprzątanie w cronie: wysłane/anulowane po 7 dniach, nieudane po 30. Brak tabeli → ostrzeżenie. */
export async function purgeOldEmailOutbox(now = Date.now()): Promise<void> {
  const admin = createAdminClient();
  const sentCutoff = new Date(now - SENT_RETENTION_DAYS * 86_400_000).toISOString();
  const failedCutoff = new Date(now - FAILED_RETENTION_DAYS * 86_400_000).toISOString();
  const first = await admin.from(TABLE).delete().in("status", ["sent", "cancelled"]).lt("created_at", sentCutoff);
  if (isMissingTable(first.error)) {
    console.warn(`[outbox] purge skipped: table missing (${first.error?.code})`);
    return;
  }
  if (first.error) console.error(`[outbox] purge failed (${errorCode(first.error)})`);
  const second = await admin.from(TABLE).delete().eq("status", "failed").lt("created_at", failedCutoff);
  if (second.error) console.error(`[outbox] purge failed (${errorCode(second.error)})`);
}
