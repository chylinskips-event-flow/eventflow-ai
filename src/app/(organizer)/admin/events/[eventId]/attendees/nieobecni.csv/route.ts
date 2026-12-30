import { getOwnEvent } from "@/lib/events";
import { toExcelCsv } from "@/lib/csv";
import { NO_SHOW_CSV_HEADER, noShowCsvRows } from "@/lib/no-show-charges";
import { getNoShowCharges, type NoShowChargeList } from "@/lib/registration-terms";

// Osoby do obciążenia opłatą za nieobecność, do wystawienia faktur w programie księgowym organizatora.
// Uprawnienia jak lista (getOwnEvent). Dane nabywców — bez logowania treści; błąd bazy = brak pliku
// (niepełny eksport wyglądałby na kompletny).
export async function GET(_req: Request, { params }: { params: Promise<{ eventId: string }> }) {
  const { eventId } = await params;
  const event = await getOwnEvent(eventId);
  if (!event) return new Response("Not found", { status: 404 });

  let list: NoShowChargeList;
  try {
    list = await getNoShowCharges(event);
  } catch {
    console.error("[no-show-csv] read failed");
    return new Response("Eksport chwilowo niedostępny. Spróbuj ponownie.", { status: 503 });
  }
  if (!list.available) return new Response("Not found", { status: 404 });
  if (!list.ended) return new Response("Lista powstaje po zakończeniu wydarzenia.", { status: 409 });

  const csv = toExcelCsv(NO_SHOW_CSV_HEADER, noShowCsvRows(list.charges, event.timezone));
  const safeName = event.slug.replace(/[^a-z0-9_-]/gi, "_").toLowerCase();
  return new Response(csv, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="nieobecni-${safeName}.csv"`,
      "Cache-Control": "no-store",
    },
  });
}
