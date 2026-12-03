import { createAdminClient } from "@/lib/supabase/admin";
import type { EditionRow } from "@/lib/event-series-core";

export type EventSeriesInfo = {
  series: { id: string; name: string } | null;
  editions: EditionRow[];
};

/**
 * Seria wydarzenia i jej edycje z liczbą zarejestrowanych (zatwierdzeni) i obecnych.
 * Wywoływać po getOwnEvent — zapytania zawężone do organizacji wydarzenia.
 * Brak tabeli serii (migracja niezastosowana) = brak serii.
 */
export async function getEventSeriesInfo(event: {
  id: string;
  organization_id: string;
  series_id?: string | null;
}): Promise<EventSeriesInfo> {
  if (!event.series_id) return { series: null, editions: [] };
  const admin = createAdminClient();
  const [{ data: series, error: seriesError }, { data: events }] = await Promise.all([
    admin
      .from("event_series")
      .select("id, name")
      .eq("id", event.series_id)
      .eq("organization_id", event.organization_id)
      .maybeSingle(),
    admin
      .from("events")
      .select("id, name, slug, status, starts_at")
      .eq("series_id", event.series_id)
      .eq("organization_id", event.organization_id)
      .is("deleted_at", null),
  ]);
  if (seriesError || !series) return { series: null, editions: [] };

  const editions = await Promise.all(
    ((events ?? []) as Omit<EditionRow, "attendees" | "checkedIn">[]).map(async (e) => {
      const [{ count: attendees }, { count: checkedIn }] = await Promise.all([
        admin.from("attendees").select("id", { count: "exact", head: true }).eq("event_id", e.id).eq("status", "approved"),
        admin
          .from("attendees")
          .select("id", { count: "exact", head: true })
          .eq("event_id", e.id)
          .eq("status", "approved")
          .not("checked_in_at", "is", null),
      ]);
      return { ...e, attendees: attendees ?? 0, checkedIn: checkedIn ?? 0 };
    }),
  );
  return { series: series as { id: string; name: string }, editions };
}

/** Własne wydarzenia spoza serii (do dołączenia istniejącego wydarzenia jako edycji). */
export async function listAttachableEvents(
  organizationId: string,
  excludeId: string,
): Promise<{ id: string; name: string; starts_at: string | null }[]> {
  const { data, error } = await createAdminClient()
    .from("events")
    .select("id, name, starts_at")
    .eq("organization_id", organizationId)
    .is("deleted_at", null)
    .is("series_id", null)
    .neq("id", excludeId)
    .order("starts_at", { ascending: false })
    .limit(100);
  if (error) return [];
  return (data ?? []) as { id: string; name: string; starts_at: string | null }[];
}

/** Nazwy serii organizacji (lista wydarzeń). Błąd = pusta mapa. */
export async function getSeriesNames(organizationId: string): Promise<Map<string, string>> {
  const { data, error } = await createAdminClient()
    .from("event_series")
    .select("id, name")
    .eq("organization_id", organizationId);
  if (error) return new Map();
  return new Map((data ?? []).map((s) => [s.id as string, s.name as string]));
}
