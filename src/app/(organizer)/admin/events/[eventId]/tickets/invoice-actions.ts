"use server";

import { revalidatePath } from "next/cache";
import { createAdminClient } from "@/lib/supabase/admin";
import { getOwnEvent } from "@/lib/events";
import { getCurrentAuthUser } from "@/lib/auth-user";
import { INVOICEABLE_ORDER_STATUSES } from "@/lib/invoice-request-core";
import { isMissingDbColumn } from "@/lib/invoice-requests";

export type InvoiceIssuedResult = { ok: true; issuedAt: string | null } | { ok: false; message: string };

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MIGRATION_MESSAGE = "Oznaczanie faktur wymaga aktualizacji bazy danych. Skontaktuj się z administratorem.";
const FAILED_MESSAGE = "Nie udało się zapisać. Spróbuj ponownie.";

/**
 * Organizator oznacza (albo cofa oznaczenie), że wystawił fakturę za zamówienie — w swoim programie
 * księgowym, Eventro faktur nie wystawia. Te same uprawnienia co pozostałe akcje zamówień
 * (getOwnEvent: właściciel albo organizator z dostępem do wydarzenia; recepcja nie).
 * Tylko zamówienia z prośbą o fakturę, w których pieniądze wpłynęły (także zwrócone — korekta).
 * Ponowne oznaczenie nie nadpisuje pierwszej daty ani osoby.
 */
export async function setInvoiceIssued(eventId: string, orderId: string, issued: boolean): Promise<InvoiceIssuedResult> {
  if (!UUID_PATTERN.test(orderId)) return { ok: false, message: "Nie znaleziono zamówienia." };
  const event = await getOwnEvent(eventId);
  if (!event) return { ok: false, message: "Brak dostępu." };
  const user = await getCurrentAuthUser();
  if (!user) return { ok: false, message: "Brak dostępu." };

  const db = createAdminClient();
  const now = new Date().toISOString();
  let query = db
    .from("orders")
    .update(issued ? { invoice_issued_at: now, invoice_issued_by: user.id } : { invoice_issued_at: null, invoice_issued_by: null })
    .eq("id", orderId)
    .eq("event_id", event.id)
    .not("invoice_data", "is", null)
    .in("status", [...INVOICEABLE_ORDER_STATUSES]);
  if (issued) query = query.is("invoice_issued_at", null);
  const { data, error } = await query.select("id, invoice_issued_at");

  if (error) {
    if (isMissingDbColumn(error)) return { ok: false, message: MIGRATION_MESSAGE };
    console.error("[invoice] mark issued failed:", error.code ?? "unknown");
    return { ok: false, message: FAILED_MESSAGE };
  }

  let issuedAt: string | null = issued ? now : null;
  if (!data || data.length === 0) {
    // Nic nie zmieniono: zamówienie już oznaczone (wtedy sukces z pierwszą datą) albo nie spełnia warunków.
    const { data: current, error: readError } = await db
      .from("orders")
      .select("id, invoice_issued_at, invoice_data, status")
      .eq("id", orderId)
      .eq("event_id", event.id)
      .maybeSingle();
    if (readError) {
      console.error("[invoice] mark issued read failed:", readError.code ?? "unknown");
      return { ok: false, message: FAILED_MESSAGE };
    }
    const row = current as { invoice_issued_at: string | null; invoice_data: unknown; status: string } | null;
    if (!row || !row.invoice_data) return { ok: false, message: "Nie znaleziono zamówienia z prośbą o fakturę." };
    if (!(INVOICEABLE_ORDER_STATUSES as readonly string[]).includes(row.status))
      return { ok: false, message: "Zamówienie nie jest opłacone — faktura nie jest potrzebna." };
    if (issued && !row.invoice_issued_at) return { ok: false, message: FAILED_MESSAGE };
    issuedAt = row.invoice_issued_at;
  }

  revalidatePath(`/admin/events/${event.id}/tickets`);
  return { ok: true, issuedAt };
}
