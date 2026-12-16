// Tagi cache publicznych danych wydarzenia (public-event-cache.ts) i ich czyszczenie po edycji.
// Osobny, lekki moduł: importują go akcje organizatora i webhooki, bez zależności od odczytów.
import { revalidateTag, updateTag } from "next/cache";

export const eventTag = (eventId: string) => `public-event:${eventId}`;
export const orgTag = (organizationId: string) => `public-org:${organizationId}`;

/**
 * Natychmiast: w akcji serwera updateTag (organizator od razu widzi swoją zmianę); poza akcją
 * (trasa API, webhook) — revalidateTag z natychmiastowym wygaśnięciem. Błąd nie przerywa zapisu.
 */
function expireTag(tag: string): void {
  try {
    updateTag(tag);
  } catch {
    try {
      revalidateTag(tag, { expire: 0 });
    } catch (e) {
      console.error("[public-cache] invalidate failed:", (e as Error)?.message ?? "");
    }
  }
}

/**
 * Po zmianie czegokolwiek, co widać na publicznych stronach wydarzenia (wydarzenie, w tym adres i status,
 * sesje, prelegenci, partnerzy, sekcje, bilety, domena, premiery).
 */
export function invalidatePublicEvent(eventId: string): void {
  expireTag(eventTag(eventId));
}

/** Po zmianie planu, uprawnień albo oznaczeń Eventro organizacji. */
export function invalidatePublicOrg(organizationId: string): void {
  expireTag(orgTag(organizationId));
}
