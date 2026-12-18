import type { NextRequest } from "next/server";
import { apiEvent, authenticateApi } from "@/lib/api-auth";
import { apiError, apiJson } from "@/lib/api-core";
import { readTicketTypesWithAvailability, reportedSold } from "@/lib/tickets";

export const dynamic = "force-dynamic";

/**
 * GET /api/v1/events/{id}/ticket-types — typy biletów; ceny w groszach. quantity_sold (nazwa bez zmian):
 * dla typu z limitem zajęte miejsca jak w kasie (sprzedane + aktywne rezerwacje, bez wygasłych).
 */
export async function GET(request: NextRequest, { params }: { params: Promise<{ eventId: string }> }) {
  const auth = await authenticateApi(request);
  if (!auth.ok) return auth.response;
  const found = await apiEvent(auth.ctx, (await params).eventId);
  if (!found.ok) return found.response;

  const { data, error } = await readTicketTypesWithAvailability(found.event.id);
  if (error) return apiError(500, "server_error", "Błąd serwera. Spróbuj ponownie.");
  return apiJson(
    {
      data: (data ?? []).map((t) => ({
        id: t.id,
        name: t.name,
        description: t.description,
        price: t.price,
        currency: t.currency,
        quantity_total: t.quantity_total,
        quantity_sold: reportedSold(t),
        sales_start: t.sales_start,
        sales_end: t.sales_end,
        enabled: t.enabled,
      })),
    },
  );
}
