// Statystyki strony wydarzenia — odczyt (service role). WYŁĄCZNIE po getOwnEvent().
import { createAdminClient } from "@/lib/supabase/admin";
import { parseVisitStats, VISIT_RETENTION_DAYS, type VisitStats } from "@/lib/page-visits-core";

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

/**
 * Sprzątanie w cronie (cancel-pending-orders): odsłony starsze niż VISIT_RETENTION_DAYS (100 dni).
 * Panel czyta najwyżej 90 dni, więc wyniki się nie zmieniają. Codziennie znika mniej więcej jeden
 * dzień odsłon. Brak tabeli (migracja niewgrana) → ostrzeżenie. Nigdy nie rzuca; w logach tylko kod błędu.
 */
export async function purgeOldPageVisits(now: Date = new Date()): Promise<void> {
  const cutoff = new Date(now.getTime() - VISIT_RETENTION_DAYS * 86_400_000).toISOString();
  try {
    const { error } = await createAdminClient().from("event_page_visits").delete().lt("created_at", cutoff);
    if (!error) return;
    if (error.code === "42P01" || error.code === "PGRST205") {
      console.warn(`[visits] purge skipped: table missing (${error.code})`);
      return;
    }
    console.error(`[visits] purge failed (${error.code ?? "unknown"})`);
  } catch (error) {
    console.error("[visits] purge failed:", error instanceof Error ? error.name : "unknown");
  }
}
