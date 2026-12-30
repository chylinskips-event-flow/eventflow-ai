import { createAdminClient } from "@/lib/supabase/admin";
import { fetchAllByKey } from "@/lib/paginate";
import { INVOICEABLE_ORDER_STATUSES } from "@/lib/invoice-request-core";
import type { OrderWithItems } from "@/lib/tickets";

// Prośby o fakturę za bilety — odczyty po stronie serwera (service_role, po autoryzacji wywołującego).

/** Brak kolumny (migracja niewgrana): 42703 z Postgresa albo PGRST204 z PostgREST (zapis). */
export function isMissingDbColumn(error: { code?: string | null } | null | undefined): boolean {
  return error?.code === "42703" || error?.code === "PGRST204";
}

/**
 * Nazwa organizacji organizatora — wystawcy faktury (informacja dla kupującego w kasie i po
 * płatności). Błąd odczytu → null (informacja bez nazwy, zakup działa dalej).
 */
export async function getInvoiceIssuerName(organizationId: string): Promise<string | null> {
  const { data, error } = await createAdminClient()
    .from("organizations")
    .select("name")
    .eq("id", organizationId)
    .maybeSingle();
  if (error) {
    console.error("[invoice] issuer read failed:", error.code ?? "unknown");
    return null;
  }
  const name = (data as { name?: unknown } | null)?.name;
  return typeof name === "string" && name.trim() ? name.trim() : null;
}

/**
 * Wszystkie opłacone zamówienia wydarzenia z prośbą o fakturę (z pozycjami), bez limitu listy
 * zamówień — filtr „Do zafakturowania” i jego licznik nie mogą gubić starszych zamówień, gdy lista
 * pokazuje tylko najnowsze. Keyset po id jak eksport CSV. Błąd bazy → complete: false (panel
 * uprzedza, że lista może być niepełna); w logu tylko kod.
 */
export async function getEventInvoiceOrders(eventId: string): Promise<{ orders: OrderWithItems[]; complete: boolean }> {
  const db = createAdminClient();
  const { data, error } = await fetchAllByKey<OrderWithItems>((after, size) => {
    let q = db
      .from("orders")
      .select("*, order_items(ticket_type_id, quantity, unit_price, line_total)")
      .eq("event_id", eventId)
      .not("invoice_data", "is", null)
      .in("status", [...INVOICEABLE_ORDER_STATUSES])
      .order("id", { ascending: true })
      .limit(size);
    if (after !== null) q = q.gt("id", after);
    return q as unknown as PromiseLike<{ data: OrderWithItems[] | null; error: unknown }>;
  });
  if (error) {
    console.error("[invoice] orders read failed:", (error as { code?: string }).code ?? "unknown");
    return { orders: [], complete: false };
  }
  return { orders: data.map((o) => ({ ...o, order_items: o.order_items ?? [] })), complete: true };
}
