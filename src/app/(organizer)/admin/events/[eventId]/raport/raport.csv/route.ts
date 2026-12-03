import { getOwnEvent } from "@/lib/events";
import { getEventReport, reportCsvRows } from "@/lib/event-report";
import { toExcelCsv } from "@/lib/csv";

// Raport po wydarzeniu jako CSV (sekcja; wskaźnik; wartość) — tylko właściciel wydarzenia.
export async function GET(_req: Request, { params }: { params: Promise<{ eventId: string }> }) {
  const { eventId } = await params;
  const event = await getOwnEvent(eventId);
  if (!event) return new Response("Not found", { status: 404 });

  const report = await getEventReport(event);
  const money = (grosze: number) => (grosze / 100).toFixed(2).replace(".", ",") + " PLN";
  const csv = toExcelCsv(["Sekcja", "Wskaźnik", "Wartość"], reportCsvRows(report, money));
  const safeName = event.slug.replace(/[^a-z0-9_-]/gi, "_").toLowerCase();
  return new Response(csv, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="raport-${safeName}.csv"`,
      "Cache-Control": "no-store",
    },
  });
}
