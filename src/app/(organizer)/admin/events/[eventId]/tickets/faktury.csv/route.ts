import { getOwnEvent } from "@/lib/events";
import { createAdminClient } from "@/lib/supabase/admin";
import { toExcelCsv } from "@/lib/csv";
import { formatDateTime } from "@/lib/format";
import { fetchAllByKey } from "@/lib/paginate";
import {
  INVOICE_CSV_HEADER,
  INVOICEABLE_ORDER_STATUSES,
  invoiceCsvRow,
  type InvoiceCsvOrder,
} from "@/lib/invoice-request-core";
import { isMissingDbColumn } from "@/lib/invoice-requests";

type Row = InvoiceCsvOrder & {
  id: string;
  paid_at: string | null;
  created_at: string;
  order_items: { ticket_type_id: string; quantity: number }[] | null;
};

const BASE_COLUMNS =
  "id, p24_session_id, p24_order_id, status, total_amount, currency, buyer_email, invoice_data, paid_at, created_at, order_items(ticket_type_id, quantity)";

// Opłacone zamówienia z prośbą o fakturę (INVOICEABLE_ORDER_STATUSES: opłacone, opłacone bez biletu,
// zwrócone — status w kolumnie) do wystawienia faktur w programie księgowym organizatora. Porzucone,
// nieudane i oczekujące płatności też mają invoice_data (zapis przy tworzeniu zamówienia) — pomijamy
// je, żeby nie wystawić faktury za nieopłacone zamówienie ani nie przekazywać danych dalej. Uprawnienia jak pozostałe akcje zamówień (getOwnEvent).
// Dane nabywców — bez logowania treści; błąd bazy = brak pliku (niepełny eksport wyglądałby na kompletny).
export async function GET(_req: Request, { params }: { params: Promise<{ eventId: string }> }) {
  const { eventId } = await params;
  const event = await getOwnEvent(eventId);
  if (!event) return new Response("Not found", { status: 404 });

  const db = createAdminClient();
  const load = (columns: string) =>
    fetchAllByKey<Row>((after, size) => {
      let q = db
        .from("orders")
        .select(columns)
        .eq("event_id", eventId)
        .not("invoice_data", "is", null)
        .in("status", [...INVOICEABLE_ORDER_STATUSES])
        .order("id", { ascending: true })
        .limit(size);
      if (after !== null) q = q.gt("id", after);
      return q as unknown as PromiseLike<{ data: Row[] | null; error: unknown }>;
    });

  let result = await load(`${BASE_COLUMNS}, invoice_issued_at`);
  // Przed migracją 20261231150000 nie ma kolumny invoice_issued_at — eksport bez daty wystawienia.
  if (result.error && isMissingDbColumn(result.error as { code?: string })) result = await load(BASE_COLUMNS);
  if (result.error) {
    console.error("[invoice-csv] read failed:", (result.error as { code?: string }).code ?? "unknown");
    return new Response("Eksport chwilowo niedostępny. Spróbuj ponownie.", { status: 503 });
  }

  const { data: types, error: typesError } = await db.from("ticket_types").select("id, name").eq("event_id", eventId);
  if (typesError) {
    console.error("[invoice-csv] ticket types read failed:", typesError.code ?? "unknown");
    return new Response("Eksport chwilowo niedostępny. Spróbuj ponownie.", { status: 503 });
  }
  const typeNames = new Map((types ?? []).map((t) => [t.id as string, t.name as string]));

  const sorted = [...result.data].sort((a, b) => (a.paid_at ?? a.created_at).localeCompare(b.paid_at ?? b.created_at));
  const rows = sorted
    .map((o) =>
      invoiceCsvRow(o, {
        paidAt: formatDateTime(o.paid_at, event.timezone) ?? "",
        issuedAt: formatDateTime(o.invoice_issued_at ?? null, event.timezone) ?? "",
        ticketNames: (o.order_items ?? [])
          .map((i) => `${i.quantity > 1 ? `${i.quantity}× ` : ""}${typeNames.get(i.ticket_type_id) ?? "Usunięty typ"}`)
          .join(", "),
      }),
    )
    .filter((r): r is string[] => r !== null);

  const csv = toExcelCsv(INVOICE_CSV_HEADER, rows);
  const safeName = event.slug.replace(/[^a-z0-9_-]/gi, "_").toLowerCase();
  return new Response(csv, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="faktury-${safeName}.csv"`,
      "Cache-Control": "no-store",
    },
  });
}
