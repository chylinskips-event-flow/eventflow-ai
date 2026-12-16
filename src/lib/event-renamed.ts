// Wydarzenie, które przed chwilą zmieniło adres: middleware mógł jeszcze pamiętać stary adres jako
// aktualny (pamięć stanu tras, do 30 s na instancję) i przepuścić żądanie do strony. Strona nie znajduje
// wtedy wydarzenia — zamiast 404 pytamy świeżo o stan trasy i przekierowujemy jak middleware
// (ta sama podstrona i parametry).
import { redirect } from "next/navigation";
import { readEventRouteStatus } from "@/lib/supabase/middleware";
import { buildEventInternalPath } from "@/lib/event-url";

import { EVENT_PATH_HEADER } from "@/lib/event-path-header";

export { EVENT_PATH_HEADER };

/** Reszta ścieżki po /e/{slug} (np. "/register?ref=mail"); "" gdy brak lub nie pasuje do adresu. */
export function restOfEventPath(slug: string, fullPath: string | null): string {
  if (!fullPath) return "";
  const prefix = `/e/${slug}`;
  let decoded: string;
  try {
    decoded = decodeURI(fullPath);
  } catch {
    return "";
  }
  const path = fullPath.startsWith(prefix) ? fullPath : decoded.startsWith(prefix) ? decoded : null;
  if (path === null) return "";
  const rest = path.slice(prefix.length);
  // Tylko podstrona ("/…") albo same parametry ("?…") — nic, co zmieniłoby adres poza wydarzeniem.
  if (rest === "" || ((rest.startsWith("/") || rest.startsWith("?")) && !rest.startsWith("//"))) return rest;
  return "";
}

/** Wywołać, gdy strony wydarzenia o tym adresie nie ma. Przekierowuje (rzuca) albo wraca bez zmian. */
export async function redirectIfEventRenamed(slug: string, requestHeaders: Headers, origin: string): Promise<void> {
  const route = await readEventRouteStatus(slug);
  if (route.kind !== "redirect") return;
  redirect(buildEventInternalPath(route.slug, restOfEventPath(slug, requestHeaders.get(EVENT_PATH_HEADER)), origin) || "/");
}
