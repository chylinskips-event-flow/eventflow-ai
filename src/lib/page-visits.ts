// Statystyki strony wydarzenia — odczyt (service role). WYŁĄCZNIE po getOwnEvent().
import { createAdminClient } from "@/lib/supabase/admin";
import { parseVisitStats, type VisitStats } from "@/lib/page-visits-core";

export async function getVisitStats(eventId: string, since: Date, timezone: string): Promise<VisitStats> {
  const { data, error } = await createAdminClient().rpc("event_visit_stats", {
    p_event_id: eventId,
    p_since: since.toISOString(),
    p_tz: timezone,
  });
  if (error) {
    console.warn("[visits] stats failed", JSON.stringify({ code: error.code, message: error.message }));
  }
  return parseVisitStats(data);
}
