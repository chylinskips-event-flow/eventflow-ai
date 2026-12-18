// Nocne sprzątanie puli biletów (cron cancel-pending-orders, 03:00).
//
// 1. Porzucone zamówienia (pending, starsze niż PENDING_ORDER_TTL_MINUTES, płatność P24) anulowane
//    razem ze zwolnieniem miejsc w jednej transakcji SQL (expire_pending_orders), partiami, bez limitu
//    1000 wierszy odczytu. Bez funkcji w bazie (migracja 20261231110000 niewgrana) — dotychczasowa pętla.
// 2. Kontrola spójności licznika quantity_sold w wydarzeniach, które się jeszcze nie skończyły
//    (reconcile_ticket_pools, po jednym wydarzeniu — krótkie blokady). Korekta w górę zawsze, w dół
//    tylko bez rezerwacji w ostatnich 5 minutach (reguła w SQL).
//
// W logach tylko liczby i id typów biletów — bez danych kupujących.
import { createAdminClient } from "@/lib/supabase/admin";
import { isMissingDbFunction } from "@/lib/db-errors";
import { PENDING_ORDER_TTL_MINUTES } from "@/lib/checkout-core";

/** Wielkość partii expire_pending_orders. */
export const EXPIRE_BATCH = 500;
/** Najwięcej partii na jedno uruchomienie (EXPIRE_BATCH × EXPIRE_MAX_BATCHES zamówień). */
export const EXPIRE_MAX_BATCHES = 20;
/** Najwięcej wydarzeń kontrolowanych na jedno uruchomienie. */
export const RECONCILE_MAX_EVENTS = 500;

export type ExpireResult = {
  cancelled: number;
  releasedItems: number;
  /** "rpc" — atomowo w SQL; "legacy" — dotychczasowa pętla (brak funkcji w bazie). */
  mode: "rpc" | "legacy";
  /** Kod błędu bazy, gdy sprzątanie przerwano. */
  error?: string;
};

export type ReconcileResult = {
  events: number;
  /** Typy z dryfem licznika. */
  drifted: number;
  fixed: number;
  /** Dryf w dół wstrzymany (świeża rezerwacja) albo nienaprawiony. */
  held: number;
  /** Funkcji kontroli nie ma w bazie (migracja niewgrana) — pominięto. */
  skipped?: true;
  error?: string;
};

type ExpireRow = { cancelled_orders: number; released_quantity: number; ticket_type_ids: string[] | null };
type ReconcileRow = { ticket_type_id: string; event_id: string; stored: number; recounted: number; fixed: boolean };

/** Anuluje porzucone zamówienia i oddaje ich miejsca do puli. */
export async function expireStalePendingOrders(): Promise<ExpireResult> {
  const supabase = createAdminClient();
  let cancelled = 0;
  let releasedItems = 0;
  const touched = new Set<string>();

  for (let batch = 0; batch < EXPIRE_MAX_BATCHES; batch++) {
    const { data, error } = await supabase.rpc("expire_pending_orders", { p_limit: EXPIRE_BATCH });
    if (error) {
      if (batch === 0 && isMissingDbFunction(error)) return expireLegacy();
      console.error(`[ticket-pool] expire failed (code ${error.code ?? "?"})`);
      return { cancelled, releasedItems, mode: "rpc", error: error.code ?? "unknown" };
    }
    const row = (Array.isArray(data) ? data[0] : data) as ExpireRow | null | undefined;
    const n = row?.cancelled_orders ?? 0;
    cancelled += n;
    releasedItems += row?.released_quantity ?? 0;
    for (const id of row?.ticket_type_ids ?? []) touched.add(id);
    if (n < EXPIRE_BATCH) break;
  }

  if (cancelled > 0) {
    console.log(
      `[ticket-pool] expired orders=${cancelled} released=${releasedItems} ticket_types=${[...touched].join(",")}`,
    );
  }
  return { cancelled, releasedItems, mode: "rpc" };
}

/** Dotychczasowe zachowanie crona (przed migracją): status, potem zwolnienie miejsc po pozycjach. */
async function expireLegacy(): Promise<ExpireResult> {
  const supabase = createAdminClient();
  const cutoff = new Date(Date.now() - PENDING_ORDER_TTL_MINUTES * 60 * 1000).toISOString();

  // Expired pending orders (p24_session_id starts with "p24_" = paid flow)
  const { data: orders, error } = await supabase
    .from("orders")
    .select("id")
    .eq("status", "pending")
    .lt("created_at", cutoff)
    .like("p24_session_id", "p24_%");
  if (error) {
    console.error(`[ticket-pool] legacy expire read failed (code ${error.code ?? "?"})`);
    return { cancelled: 0, releasedItems: 0, mode: "legacy", error: error.code ?? "unknown" };
  }

  let cancelled = 0;
  let releasedItems = 0;
  for (const order of orders ?? []) {
    // Atomic guard: only cancel if still pending (concurrent webhook may have paid it)
    const { data: updated } = await supabase
      .from("orders")
      .update({ status: "cancelled" })
      .eq("id", order.id)
      .eq("status", "pending")
      .select("id")
      .maybeSingle();
    if (!updated) continue; // already fulfilled or cancelled elsewhere
    cancelled++;

    const { data: items } = await supabase
      .from("order_items")
      .select("ticket_type_id, quantity")
      .eq("order_id", order.id);
    for (const item of items ?? []) {
      await supabase.rpc("unreserve_ticket_quantity", {
        p_ticket_type_id: item.ticket_type_id,
        p_quantity: item.quantity,
      });
      releasedItems++;
    }
  }
  if (cancelled > 0) console.log(`[ticket-pool] legacy expired orders=${cancelled} released=${releasedItems}`);
  return { cancelled, releasedItems, mode: "legacy" };
}

/** Kontrola i korekta liczników puli w wydarzeniach, które się jeszcze nie skończyły. */
export async function reconcileActiveTicketPools(): Promise<ReconcileResult> {
  const supabase = createAdminClient();
  const result: ReconcileResult = { events: 0, drifted: 0, fixed: 0, held: 0 };

  const { data: events, error } = await supabase.rpc("ticket_pool_events_to_reconcile");
  if (error) {
    if (isMissingDbFunction(error)) return { ...result, skipped: true };
    console.error(`[ticket-pool] reconcile events read failed (code ${error.code ?? "?"})`);
    return { ...result, error: error.code ?? "unknown" };
  }

  const ids = ((events ?? []) as { event_id: string }[]).map((e) => e.event_id);
  if (ids.length > RECONCILE_MAX_EVENTS) {
    console.error(`[ticket-pool] reconcile capped at ${RECONCILE_MAX_EVENTS} of ${ids.length} events`);
  }
  const fixedIds: string[] = [];
  const heldIds: string[] = [];

  for (const eventId of ids.slice(0, RECONCILE_MAX_EVENTS)) {
    const { data: rows, error: rpcError } = await supabase.rpc("reconcile_ticket_pools", {
      p_event_id: eventId,
      p_fix: true,
    });
    if (rpcError) {
      if (isMissingDbFunction(rpcError)) return { ...result, skipped: true };
      // Jedno wydarzenie nie zatrzymuje kontroli pozostałych.
      console.error(`[ticket-pool] reconcile failed for event ${eventId} (code ${rpcError.code ?? "?"})`);
      result.error = rpcError.code ?? "unknown";
      continue;
    }
    result.events++;
    for (const row of (rows ?? []) as ReconcileRow[]) {
      result.drifted++;
      if (row.fixed) {
        result.fixed++;
        fixedIds.push(`${row.ticket_type_id}:${row.stored}->${row.recounted}`);
      } else {
        result.held++;
        heldIds.push(`${row.ticket_type_id}:${row.stored}/${row.recounted}`);
      }
    }
  }

  if (result.drifted > 0) {
    console.log(
      `[ticket-pool] pool drift fixed=${fixedIds.join(",") || "-"} held=${heldIds.join(",") || "-"}`,
    );
  }
  return result;
}
