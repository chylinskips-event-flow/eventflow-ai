import type { NextRequest } from "next/server";
import { apiEvent, authenticateApi } from "@/lib/api-auth";
import { apiError, apiList, parsePage } from "@/lib/api-core";
import { createAdminClient } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";

const STATUSES = new Set(["pending", "paid", "cancelled", "refunded", "failed", "paid_overbooked"]);

/** GET /api/v1/events/{id}/orders — zamówienia biletów z pozycjami; kwoty w groszach. ?status= */
export async function GET(request: NextRequest, { params }: { params: Promise<{ eventId: string }> }) {
  const auth = await authenticateApi(request);
  if (!auth.ok) return auth.response;
  const found = await apiEvent(auth.ctx, (await params).eventId);
  if (!found.ok) return found.response;

  const q = request.nextUrl.searchParams;
  const page = parsePage(q);
  const status = q.get("status");
  if (status && !STATUSES.has(status)) return apiError(400, "invalid_request", "Nieznany status zamówienia.");

  let query = createAdminClient()
    .from("orders")
    .select(
      "id, status, buyer_first_name, buyer_last_name, buyer_name, buyer_email, total_amount, currency, created_at, paid_at, order_items(ticket_type_id, quantity, unit_price, line_total)",
      { count: "exact" },
    )
    .eq("event_id", found.event.id)
    .order("created_at", { ascending: true })
    .order("id", { ascending: true })
    .range(page.offset, page.offset + page.limit - 1);
  if (status) query = query.eq("status", status);
  const { data, count, error } = await query;
  if (error) return apiError(500, "server_error", "Błąd serwera. Spróbuj ponownie.");

  return apiList(
    (data ?? []).map((o) => ({
      id: o.id,
      status: o.status,
      buyer: {
        first_name: o.buyer_first_name,
        last_name: o.buyer_last_name,
        name: o.buyer_name,
        email: o.buyer_email,
      },
      total_amount: o.total_amount,
      currency: o.currency,
      created_at: o.created_at,
      paid_at: o.paid_at,
      items: ((o as { order_items?: { ticket_type_id: string; quantity: number; unit_price: number; line_total: number }[] }).order_items ?? []).map((i) => ({
        ticket_type_id: i.ticket_type_id,
        quantity: i.quantity,
        unit_price: i.unit_price,
        line_total: i.line_total,
      })),
    })),
    page,
    count ?? null,
  );
}
