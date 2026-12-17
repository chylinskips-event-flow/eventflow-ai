import { NextResponse, type NextRequest } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { purgeClosedInquiries } from "@/lib/sales-inquiry-retention";
import { purgeOldUsageCounters } from "@/lib/usage-limits";
import { purgeOldRateLimitHits } from "@/lib/registration-rate-limit";
import { purgeOldAccessLinkRequests } from "@/lib/access-link";
import { processOutbox, purgeOldEmailOutbox, type OutboxRunResult } from "@/lib/email/outbox";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
// Dosyłanie zaległych maili z kolejki (do 50, każdy z limitem czasu i ponowieniami) może potrwać.
export const maxDuration = 300;

// DB hygiene: marks stale pending orders as cancelled.
// Correctness does NOT depend on this cron — try_reserve_ticket_quantity subtracts
// expired pending lazily on every reservation attempt, and unreserve_ticket_quantity
// is called immediately on explicit P24 failures via the webhook.
// This daily sweep just keeps the orders table tidy and quantity_sold accurate.
// Przy okazji: usuwa zapytania z /kontakt zamknięte ponad 12 miesięcy temu (osobny cron
// nie jest potrzebny — limit zadań cyklicznych w Vercel). Czyści też liczniki limitu prób
// rejestracji starsze niż doba (rate_limit_hits) i wiersze limitu „Wejdź ponownie”
// (attendee_access_link_requests). Dosyła zaległe maile z kolejki (email_outbox)
// i usuwa stare wpisy kolejki.
const TTL_MINUTES = 20;

export async function GET(request: NextRequest) {
  const secret = process.env.CRON_SECRET;
  const authorized =
    Boolean(secret) &&
    request.headers.get("authorization") === `Bearer ${secret}`;

  if (!authorized) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const supabase = createAdminClient();
  const cutoff = new Date(Date.now() - TTL_MINUTES * 60 * 1000).toISOString();

  // Find expired pending orders (p24_session_id starts with "p24_" = paid flow)
  const { data: orders } = await supabase
    .from("orders")
    .select("id")
    .eq("status", "pending")
    .lt("created_at", cutoff)
    .like("p24_session_id", "p24_%");

  const inquiriesDeleted = await purgeClosedInquiries();
  await purgeOldUsageCounters();
  await purgeOldRateLimitHits();
  await purgeOldAccessLinkRequests();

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

  if (!orders || orders.length === 0) {
    return NextResponse.json({ cancelled: 0, inquiriesDeleted, emailOutbox });
  }

  let cancelled = 0;
  const released: string[] = [];

  for (const order of orders) {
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

    // Release reserved quantity for each item
    const { data: items } = await supabase
      .from("order_items")
      .select("ticket_type_id, quantity")
      .eq("order_id", order.id);

    for (const item of items ?? []) {
      await supabase.rpc("unreserve_ticket_quantity", {
        p_ticket_type_id: item.ticket_type_id,
        p_quantity: item.quantity,
      });
      released.push(item.ticket_type_id);
    }
  }

  console.log(`cancel-pending-orders: cancelled=${cancelled}, released=${released.length} items`);
  return NextResponse.json({ cancelled, releasedItems: released.length, inquiriesDeleted, emailOutbox });
}
