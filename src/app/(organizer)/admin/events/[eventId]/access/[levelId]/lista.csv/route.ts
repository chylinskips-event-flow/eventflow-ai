import { isTransientDbError } from "@/lib/db-errors";
import { getOwnEvent } from "@/lib/events";
import { getAccessReportCsv, getEventAccessLevel } from "@/lib/access-levels";
import { DEFAULT_TIMEZONE } from "@/lib/timezones";

// Lista osób z dostępem do dodatkowego wejścia i godzina wejścia (frekwencja).
export async function GET(
  _req: Request,
  { params }: { params: Promise<{ eventId: string; levelId: string }> },
) {
  const { eventId, levelId } = await params;
  const event = await getOwnEvent(eventId);
  if (!event) return new Response("Not found", { status: 404 });
  const level = await getEventAccessLevel(eventId, levelId);
  if (!level) return new Response("Not found", { status: 404 });

  let csv: string;
  try {
    csv = await getAccessReportCsv(level, event.timezone ?? DEFAULT_TIMEZONE);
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
      "Content-Disposition": `attachment; filename="wejscie-${safeName}-${level.id.slice(0, 8)}.csv"`,
      "Cache-Control": "no-store",
    },
  });
}
