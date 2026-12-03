import type { NextRequest } from "next/server";
import { apiEvent, authenticateApi } from "@/lib/api-auth";
import { apiError } from "@/lib/api-core";
import { createAdminClient } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";

/** GET /api/v1/events/{id}/ticket-types — typy biletów; ceny w groszach. */
export async function GET(request: NextRequest, { params }: { params: Promise<{ eventId: string }> }) {
  const auth = await authenticateApi(request);
  if (!auth.ok) return auth.response;
  const found = await apiEvent(auth.ctx, (await params).eventId);
  if (!found.ok) return found.response;

  const { data, error } = await createAdminClient()
    .from("ticket_types")
    .select("id, name, description, price, currency, quantity_total, quantity_sold, sales_start, sales_end, enabled")
    .eq("event_id", found.event.id)
    .order("position", { ascending: true });
  if (error) return apiError(500, "server_error", "Błąd serwera. Spróbuj ponownie.");
  return Response.json(
    {
      data: (data ?? []).map((t) => ({
        id: t.id,
        name: t.name,
        description: t.description,
        price: t.price,
        currency: t.currency,
        quantity_total: t.quantity_total,
        quantity_sold: t.quantity_sold,
        sales_start: t.sales_start,
        sales_end: t.sales_end,
        enabled: t.enabled,
      })),
    },
    { headers: { "Cache-Control": "no-store" } },
  );
}
