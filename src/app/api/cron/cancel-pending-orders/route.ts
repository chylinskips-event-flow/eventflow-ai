import { NextResponse, type NextRequest } from "next/server";
import {
  expireStalePendingOrders,
  reconcileActiveTicketPools,
  type ExpireResult,
  type ReconcileResult,
} from "@/lib/ticket-pool";
import { purgeClosedInquiries } from "@/lib/sales-inquiry-retention";
import { purgeOldUsageCounters } from "@/lib/usage-limits";
import { purgeOldRateLimitHits } from "@/lib/registration-rate-limit";
import { purgeOldAccessLinkRequests } from "@/lib/access-link";
import { purgeOldPageVisits } from "@/lib/page-visits";
import { processOutbox, purgeOldEmailOutbox, type OutboxRunResult } from "@/lib/email/outbox";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
// Dosyłanie zaległych maili z kolejki (do 50, każdy z limitem czasu i ponowieniami) może potrwać.
export const maxDuration = 300;

// DB hygiene: marks stale pending orders as cancelled.
// Correctness does NOT depend on this cron — try_reserve_ticket_quantity subtracts
// expired pending lazily on every reservation attempt, and unreserve_ticket_quantity
// is called immediately on explicit P24 failures via the webhook.
// Porzucone zamówienia anuluje atomowo expire_pending_orders (status i zwolnienie miejsc w jednej
// transakcji, partiami), a reconcile_ticket_pools koryguje dryf licznika quantity_sold w wydarzeniach,
// które się jeszcze nie skończyły (lib/ticket-pool.ts; bez migracji — dotychczasowa pętla).
// Przy okazji: usuwa zapytania z /kontakt zamknięte ponad 12 miesięcy temu (osobny cron
// nie jest potrzebny — limit zadań cyklicznych w Vercel). Czyści też liczniki limitu prób
// rejestracji starsze niż doba (rate_limit_hits) i wiersze limitu „Wejdź ponownie”
// (attendee_access_link_requests) oraz statystyki strony starsze niż 100 dni (event_page_visits). Dosyła zaległe maile z kolejki (email_outbox)
// i usuwa stare wpisy kolejki.
export async function GET(request: NextRequest) {
  const secret = process.env.CRON_SECRET;
  const authorized =
    Boolean(secret) &&
    request.headers.get("authorization") === `Bearer ${secret}`;

  if (!authorized) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  // Pula biletów: najpierw porzucone zamówienia, potem kontrola licznika (widzi już anulowane).
  // Błąd tu nie może zatrzymać pozostałego sprzątania.
  let expired: ExpireResult;
  try {
    expired = await expireStalePendingOrders();
  } catch (err) {
    console.error("cancel-pending-orders: expire failed:", err instanceof Error ? err.name : "unknown");
    expired = { cancelled: 0, releasedItems: 0, mode: "rpc", error: "expire_failed" };
  }
  let reconciled: ReconcileResult;
  try {
    reconciled = await reconcileActiveTicketPools();
  } catch (err) {
    console.error("cancel-pending-orders: reconcile failed:", err instanceof Error ? err.name : "unknown");
    reconciled = { events: 0, drifted: 0, fixed: 0, held: 0, error: "reconcile_failed" };
  }

  const inquiriesDeleted = await purgeClosedInquiries();
  await purgeOldUsageCounters();
  await purgeOldRateLimitHits();
  await purgeOldAccessLinkRequests();
  // Statystyki strony: panel czyta najwyżej 90 dni, usuwamy wpisy starsze niż VISIT_RETENTION_DAYS (100).
  await purgeOldPageVisits();

  // Kolejka maili: błąd tu nie może zatrzymać sprzątania zamówień.
  let emailOutbox: OutboxRunResult | { error: string };
  try {
    // Budżet + najdłuższa wysyłka jednego wiersza (45 s) + sprzątanie przed i po — poniżej maxDuration (300 s).
    emailOutbox = await processOutbox({ limit: 50, budgetMs: 180_000 });
  } catch (err) {
    console.error("cancel-pending-orders: email outbox failed:", err instanceof Error ? err.name : "unknown");
    emailOutbox = { error: "outbox_failed" };
  }
  try {
    await purgeOldEmailOutbox();
  } catch (err) {
    console.error("cancel-pending-orders: email outbox purge failed:", err instanceof Error ? err.name : "unknown");
  }

  console.log(
    `cancel-pending-orders: cancelled=${expired.cancelled}, released=${expired.releasedItems}, ` +
      `pool_drift=${reconciled.drifted}, pool_fixed=${reconciled.fixed}`,
  );
  return NextResponse.json({
    cancelled: expired.cancelled,
    releasedItems: expired.releasedItems,
    ticketPools: { expire: expired, reconcile: reconciled },
    inquiriesDeleted,
    emailOutbox,
  });
}
