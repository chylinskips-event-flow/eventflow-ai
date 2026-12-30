import { createAdminClient } from "@/lib/supabase/admin";
import { TransientDbError } from "@/lib/db-errors";
import { fetchAllByKey, selectAllById } from "@/lib/paginate";
import type { AttendeeProfile } from "@/lib/attendee-fields";
import {
  chargeReason,
  dedupeCharges,
  deletionEffect,
  eventHasEnded,
  hasNoShowColumns,
  parseStoredTerms,
  type ChargeReason,
  type DeletionEffect,
  type NoShowEventFields,
  type RegistrationTermsRecord,
  type StoredRegistrationTerms,
} from "@/lib/no-show-core";

// Zaakceptowane warunki udziału i dane do faktury (attendee_registration_terms, migracja
// 20261231160000) — odczyty i zapisy przez service_role. Uprawnienia sprawdza wywołujący PRZED
// wejściem tutaj (sesja uczestnika albo getOwnEvent); każde zapytanie i tak zawęża event_id.
//
// Bez migracji: odczyty zwracają brak danych, a zapisy — wynik "unavailable". W logach tylko kody błędów.
// Odwołanie z mailem do uczestnika: cancelRegistrationAndNotify (registration-cancel.ts).

const TABLE = "attendee_registration_terms";
const TERMS_COLUMNS =
  "attendee_id, event_id, fee_net, currency, free_cancel_until, terms_text, accepted_at, approved_at, invoice_data, late_cancel, fee_waived_at, fee_invoiced_at";

type DbError = { code?: string | null; message?: string | null; details?: string | null };

/** Brak tabeli, kolumny albo funkcji — migracja niewgrana. */
export function isMissingNoShowSchema(error: { code?: string | null } | null | undefined): boolean {
  return ["42P01", "PGRST205", "42703", "PGRST204", "42883", "PGRST202"].includes(error?.code ?? "");
}

/**
 * Warunki zaakceptowane przez uczestnika; null = brak (zapis bez warunków, import, bilet, partner)
 * albo migracja niewgrana. Błąd bazy → TransientDbError.
 */
export async function readRegistrationTerms(attendeeId: string, eventId: string): Promise<StoredRegistrationTerms | null> {
  const { data, error } = await createAdminClient()
    .from(TABLE)
    .select(TERMS_COLUMNS)
    .eq("attendee_id", attendeeId)
    .eq("event_id", eventId)
    .maybeSingle();
  if (error) {
    if (isMissingNoShowSchema(error)) return null;
    throw new TransientDbError("registration terms", error.code);
  }
  return parseStoredTerms(data);
}

// ── Zapis ──────────────────────────────────────────────────────────────────

export type RegisteredAttendee = { id: string; qr_code_token: string; check_in_token: string };

/**
 * Zapisuje uczestnika razem z warunkami w jednej transakcji. Tylko gdy parseRegistrationTermsForm
 * zwróciło record. Błąd (także brak migracji) = nikt nie został zapisany; NIE wolno wtedy wracać do
 * zwykłego zapisu bez warunków. Zajęty adres: error pasuje do isActiveEmailConflict.
 */
export async function registerAttendeeWithTerms(input: {
  eventId: string;
  firstName: string;
  lastName: string;
  email: string;
  profile: AttendeeProfile;
  marketingConsent: boolean;
  status: "pending" | "approved";
  terms: RegistrationTermsRecord;
}): Promise<{ data: RegisteredAttendee; error: null } | { data: null; error: DbError }> {
  const { profile, terms } = input;
  const { data, error } = await createAdminClient().rpc("register_attendee_with_terms", {
    p_event_id: input.eventId,
    p_first_name: input.firstName,
    p_last_name: input.lastName,
    p_email: input.email,
    p_company: profile.company,
    p_job_title: profile.job_title,
    p_industry: profile.industry,
    p_interests: profile.interests,
    p_goal: profile.goal,
    p_marketing_consent: input.marketingConsent,
    p_status: input.status,
    p_fee_net: terms.feeNet,
    p_currency: terms.currency,
    p_free_cancel_until: terms.freeCancelUntil,
    p_terms_text: terms.termsText,
    p_invoice_data: terms.invoiceData,
  });
  if (error) {
    if (error.code !== "23505") console.error("[registration-terms] register failed:", error.code ?? "unknown");
    return { data: null, error };
  }
  const row = data as Partial<RegisteredAttendee> | null;
  if (!row?.id || !row.qr_code_token || !row.check_in_token) {
    console.error("[registration-terms] register: unexpected result shape");
    return { data: null, error: { code: "unexpected_result" } };
  }
  return { data: { id: row.id, qr_code_token: row.qr_code_token, check_in_token: row.check_in_token }, error: null };
}

// ── Odwołanie ──────────────────────────────────────────────────────────────

const CANCEL_RESULTS = ["cancelled", "already_cancelled", "checked_in", "ended", "not_allowed", "not_found"] as const;

/** unavailable = migracja niewgrana, error = błąd bazy (można spróbować ponownie). */
export type CancelResult = (typeof CANCEL_RESULTS)[number] | "unavailable" | "error";

/** Odwołanie rezerwacji bez maila. Strony i akcje używają cancelRegistrationAndNotify. */
export async function cancelAttendeeRegistration(
  attendeeId: string,
  eventId: string,
): Promise<{ result: CancelResult; late: boolean }> {
  const { data, error } = await createAdminClient().rpc("cancel_attendee_registration", {
    p_attendee_id: attendeeId,
    p_event_id: eventId,
  });
  if (error) {
    if (isMissingNoShowSchema(error)) return { result: "unavailable", late: false };
    console.error("[registration-terms] cancel failed:", error.code ?? "unknown");
    return { result: "error", late: false };
  }
  const row = data as { result?: unknown; late?: unknown } | null;
  const result = CANCEL_RESULTS.find((r) => r === row?.result);
  if (!result) {
    console.error("[registration-terms] cancel: unexpected result shape");
    return { result: "error", late: false };
  }
  return { result, late: row?.late === true };
}

export type CancellationAccess = {
  /** Pokazać link i formularz odwołania. */
  offered: boolean;
  /** Dlaczego nie (null, gdy offered). */
  reason: "off" | "inactive" | "checked_in" | "ended" | "not_self_registered" | null;
  terms: StoredRegistrationTerms | null;
};

/**
 * Czy uczestnik może sam odwołać rezerwację (te same warunki co funkcja w bazie). Tylko wydarzenia
 * z opłatą albo danymi do faktury oraz osoby, które zaakceptowały warunki wcześniej — także gdy
 * organizator potem wyłączył opłatę. Bilety, import i osoby partnera bez warunków: nie.
 * `attendee` musi pochodzić z select * (imported_at, partner_id). Błąd bazy → TransientDbError.
 */
export async function getCancellationAccess(
  event: NoShowEventFields & { id: string; status: string; starts_at: string | null; ends_at: string | null },
  attendee: {
    id: string;
    status: string;
    checked_in_at: string | null;
    imported_at?: string | null;
    partner_id?: string | null;
  },
  now: Date = new Date(),
): Promise<CancellationAccess> {
  const denied = (reason: CancellationAccess["reason"], terms: StoredRegistrationTerms | null = null) => ({
    offered: false,
    reason,
    terms,
  });
  if (!hasNoShowColumns(event)) return denied("off");
  const terms = await readRegistrationTerms(attendee.id, event.id);
  const configured = (event.no_show_fee_net ?? null) !== null || (event.registration_invoice ?? "off") !== "off";
  if (!configured && !terms) return denied("off");
  if (attendee.status !== "pending" && attendee.status !== "approved") return denied("inactive", terms);
  if (attendee.checked_in_at) return denied("checked_in", terms);
  if (eventHasEnded(event, now)) return denied("ended", terms);
  if (!terms) {
    if (attendee.imported_at || attendee.partner_id) return denied("not_self_registered");
    const { data, error } = await createAdminClient()
      .from("tickets")
      .select("id")
      .eq("event_id", event.id)
      .eq("attendee_id", attendee.id)
      .limit(1);
    if (error) throw new TransientDbError("attendee tickets", error.code);
    if (data && data.length > 0) return denied("not_self_registered");
  }
  return { offered: true, reason: null, terms };
}

/**
 * Skutek samodzielnego usunięcia danych (profil uczestnika). Tożsamość sprawdza wywołujący.
 * Błąd bazy → TransientDbError.
 */
export async function getDeletionEffect(
  event: NoShowEventFields & { id: string; status: string; starts_at: string | null; ends_at: string | null },
  attendee: { id: string; checked_in_at: string | null },
  now: Date = new Date(),
): Promise<DeletionEffect> {
  if (!hasNoShowColumns(event)) return "none";
  return deletionEffect(await readRegistrationTerms(attendee.id, event.id), attendee, event, now);
}

// ── Organizator ────────────────────────────────────────────────────────────

export type AttendeeCancellation = { cancelledAt: string; late: boolean };

/**
 * Uczestnicy wydarzenia, którzy sami odwołali rezerwację (id → data, czy po terminie) — oznaczenie
 * „Odwołany” na liście. Bez migracji albo przy błędzie odczytu: pusty wynik (lista działa jak dotąd).
 */
export async function getEventCancellations(eventId: string): Promise<Record<string, AttendeeCancellation>> {
  const db = createAdminClient();
  const attendees = await fetchAllByKey<{ id: string; cancelled_at: string }>((after, size) => {
    let q = db
      .from("attendees")
      .select("id, cancelled_at")
      .eq("event_id", eventId)
      .not("cancelled_at", "is", null)
      .order("id", { ascending: true })
      .limit(size);
    if (after !== null) q = q.gt("id", after);
    return q;
  });
  const late = attendees.error || attendees.data.length === 0
    ? null
    : await fetchAllByKey<{ attendee_id: string }, "attendee_id">(
        (after, size) => {
          let q = db
            .from(TABLE)
            .select("attendee_id")
            .eq("event_id", eventId)
            .eq("late_cancel", true)
            .order("attendee_id", { ascending: true })
            .limit(size);
          if (after !== null) q = q.gt("attendee_id", after);
          return q;
        },
        { key: "attendee_id" },
      );
  const error = (attendees.error ?? late?.error) as DbError | null | undefined;
  if (error && !isMissingNoShowSchema(error)) {
    console.error("[registration-terms] cancellations read failed:", error.code ?? "unknown");
  }
  if (attendees.error) return {};
  const lateIds = new Set((late?.data ?? []).map((r) => r.attendee_id));
  return Object.fromEntries(
    attendees.data.map((a) => [a.id, { cancelledAt: a.cancelled_at, late: lateIds.has(a.id) }]),
  );
}

/**
 * Czy w wydarzeniu ktoś zaakceptował opłatę (także gdy organizator potem ją wyłączył) — link do listy
 * „Nieobecni do obciążenia”. Bez migracji albo przy błędzie odczytu: false.
 */
export async function hasAcceptedFees(eventId: string): Promise<boolean> {
  const { data, error } = await createAdminClient()
    .from(TABLE)
    .select("attendee_id")
    .eq("event_id", eventId)
    .not("fee_net", "is", null)
    .limit(1);
  if (error) {
    if (!isMissingNoShowSchema(error)) console.error("[registration-terms] fee check failed:", error.code ?? "unknown");
    return false;
  }
  return Boolean(data && data.length > 0);
}

export type NoShowCharge = {
  attendeeId: string;
  firstName: string | null;
  lastName: string | null;
  email: string | null;
  company: string | null;
  reason: ChargeReason;
  cancelledAt: string | null;
  /** feeNet jest zawsze ustawione. */
  terms: StoredRegistrationTerms & { feeNet: number };
  state: "to_charge" | "waived" | "invoiced";
};

export type NoShowChargeList =
  | { available: false }
  /** Wydarzenie jeszcze trwa albo się nie zaczęło — nikogo nie można obciążyć. */
  | { available: true; ended: false; charges: [] }
  | {
      available: true;
      ended: true;
      charges: NoShowCharge[];
      /** Ile zapisów ma zaakceptowaną opłatę (także obecni i odwołani w terminie). */
      acceptedCount: number;
      /** Ilu uczestników zameldowano; 0 = recepcja nie była używana, więc lista obejmuje wszystkich. */
      checkedInCount: number;
    };

type ChargeRow = Record<string, unknown> & {
  attendee_id: string;
  attendee: {
    first_name: string | null;
    last_name: string | null;
    email: string | null;
    company: string | null;
    status: string;
    checked_in_at: string | null;
    cancelled_at: string | null;
  } | null;
};

/**
 * „Nieobecni do obciążenia”: osoby z zaakceptowaną opłatą, które nie przyszły albo odwołały
 * rezerwację po terminie — także zwolnione z opłaty i z wystawioną fakturą (state). Sortowanie po
 * nazwisku. Błąd bazy → TransientDbError (niepełna lista byłaby gorsza niż komunikat).
 */
export async function getNoShowCharges(
  event: NoShowEventFields & { id: string; status: string; starts_at: string | null; ends_at: string | null },
  now: Date = new Date(),
): Promise<NoShowChargeList> {
  if (!hasNoShowColumns(event)) return { available: false };
  // Szkic = wydarzenie wycofane z publikacji (np. odwołane): nikogo nie obciążamy.
  if (event.status === "draft" || !eventHasEnded(event, now)) return { available: true, ended: false, charges: [] };

  const db = createAdminClient();
  const { data: rows, error } = await fetchAllByKey<ChargeRow, "attendee_id">(
    (after, size) => {
      let q = db
        .from(TABLE)
        .select(
          `${TERMS_COLUMNS}, attendee:attendees!inner(first_name, last_name, email, company, status, checked_in_at, cancelled_at)`,
        )
        .eq("event_id", event.id)
        .not("fee_net", "is", null)
        .order("attendee_id", { ascending: true })
        .limit(size);
      if (after !== null) q = q.gt("attendee_id", after);
      return q as unknown as PromiseLike<{ data: ChargeRow[] | null; error: unknown }>;
    },
    { key: "attendee_id" },
  );
  if (error) {
    if (isMissingNoShowSchema(error as DbError)) return { available: false };
    throw new TransientDbError("no-show charges", (error as DbError).code);
  }

  let charges: NoShowCharge[] = [];
  for (const row of rows) {
    const a = row.attendee;
    const terms = parseStoredTerms(row);
    if (!a || !terms || terms.feeNet === null) continue;
    const reason = chargeReason(
      { status: a.status, checkedInAt: a.checked_in_at, cancelledAt: a.cancelled_at, terms },
      true,
      event,
    );
    if (!reason) continue;
    charges.push({
      attendeeId: terms.attendeeId,
      firstName: a.first_name,
      lastName: a.last_name,
      email: a.email,
      company: a.company,
      reason,
      cancelledAt: a.cancelled_at,
      terms: { ...terms, feeNet: terms.feeNet },
      state: terms.feeInvoicedAt ? "invoiced" : terms.feeWaivedAt ? "waived" : "to_charge",
    });
  }

  // Osoba, która odwołała po terminie i zapisała się ponownie: decyduje aktywny zapis.
  if (charges.some((c) => c.reason === "late_cancel")) {
    const active = await selectAllById<{ id: string; email: string | null }>("approved attendees", (after, size) => {
      let q = db
        .from("attendees")
        .select("id, email")
        .eq("event_id", event.id)
        .eq("status", "approved")
        .order("id", { ascending: true })
        .limit(size);
      if (after !== null) q = q.gt("id", after);
      return q;
    });
    charges = dedupeCharges(charges, active.map((a) => a.email));
  }

  const { count, error: countError } = await db
    .from("attendees")
    .select("id", { count: "exact", head: true })
    .eq("event_id", event.id)
    .not("checked_in_at", "is", null);
  if (countError) throw new TransientDbError("checked-in count", countError.code);

  charges.sort(
    (a, b) =>
      (a.lastName ?? "").localeCompare(b.lastName ?? "", "pl") ||
      (a.firstName ?? "").localeCompare(b.firstName ?? "", "pl") ||
      (a.attendeeId < b.attendeeId ? -1 : 1),
  );
  return { available: true, ended: true, charges, acceptedCount: rows.length, checkedInCount: count ?? 0 };
}

export type FeeMarkResult =
  | { ok: true; at: string | null }
  /** conflict = zwolnienie i wystawiona faktura wykluczają się; najpierw trzeba cofnąć drugie oznaczenie. */
  | { ok: false; reason: "not_found" | "conflict" | "unavailable" | "error" };

type MarkColumn = "fee_waived_at" | "fee_invoiced_at";

async function markFee(
  eventId: string,
  attendeeId: string,
  column: MarkColumn,
  other: MarkColumn,
  on: boolean,
): Promise<FeeMarkResult> {
  const db = createAdminClient();
  const now = new Date().toISOString();
  let query = db
    .from(TABLE)
    .update({ [column]: on ? now : null })
    .eq("attendee_id", attendeeId)
    .eq("event_id", eventId)
    .not("fee_net", "is", null);
  // Ponowne oznaczenie nie nadpisuje pierwszej daty.
  if (on) query = query.is(column, null).is(other, null);
  const { data, error } = await query.select("attendee_id");
  if (error) {
    if (isMissingNoShowSchema(error)) return { ok: false, reason: "unavailable" };
    console.error("[registration-terms] fee mark failed:", error.code ?? "unknown");
    return { ok: false, reason: "error" };
  }
  if (data && data.length > 0) return { ok: true, at: on ? now : null };

  let current: StoredRegistrationTerms | null;
  try {
    current = await readRegistrationTerms(attendeeId, eventId);
  } catch {
    return { ok: false, reason: "error" };
  }
  if (!current || current.feeNet === null) return { ok: false, reason: "not_found" };
  const at = column === "fee_waived_at" ? current.feeWaivedAt : current.feeInvoicedAt;
  if (on && !at) return { ok: false, reason: "conflict" };
  return { ok: true, at };
}

/** „Zwolnij z opłaty” (false = cofnij). Wywołujący sprawdza getOwnEvent(eventId). */
export function setFeeWaived(eventId: string, attendeeId: string, waived: boolean): Promise<FeeMarkResult> {
  return markFee(eventId, attendeeId, "fee_waived_at", "fee_invoiced_at", waived);
}

/** „Faktura wystawiona” (false = cofnij). Wywołujący sprawdza getOwnEvent(eventId). */
export function setFeeInvoiced(eventId: string, attendeeId: string, invoiced: boolean): Promise<FeeMarkResult> {
  return markFee(eventId, attendeeId, "fee_invoiced_at", "fee_waived_at", invoiced);
}
