import { isTransientDbError } from "@/lib/db-errors";
import { getOwnEvent } from "@/lib/events";
import { getEventMeal, getMealReportCsv } from "@/lib/meals";
import { DEFAULT_TIMEZONE } from "@/lib/timezones";

// Lista wydanych posiłków do rozliczenia z lokalem.
export async function GET(
  _req: Request,
  { params }: { params: Promise<{ eventId: string; mealId: string }> },
) {
  const { eventId, mealId } = await params;
  const event = await getOwnEvent(eventId);
  if (!event) return new Response("Not found", { status: 404 });
  const meal = await getEventMeal(eventId, mealId);
  if (!meal) return new Response("Not found", { status: 404 });

  let csv: string;
  try {
    csv = await getMealReportCsv(meal, event.timezone ?? DEFAULT_TIMEZONE);
  } catch (e) {
    // Błąd bazy: nie wysyłamy niepełnego pliku — 503, organizator ponowi pobranie.
    if (!isTransientDbError(e)) throw e;
    console.error("[csv] " + e.message);
    return new Response("Chwilowy problem z połączeniem. Spróbuj ponownie za chwilę.", {
      status: 503,
      headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store", "Retry-After": "10" },
    });
  }
  const safeName = event.slug.replace(/[^a-z0-9_-]/gi, "_").toLowerCase();
  return new Response(csv, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="posilek-${safeName}-${meal.id.slice(0, 8)}.csv"`,
      "Cache-Control": "no-store",
    },
  });
}
