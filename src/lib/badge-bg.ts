// Tło identyfikatora — czysta logika (bez bazy).

const PUBLIC_PREFIX = "/storage/v1/object/public/event-logos/";

/**
 * Ścieżka pliku tła w buckecie event-logos z publicznego URL. Zwraca tylko pliki tła tego
 * wydarzenia (`<eventId>/badge-bg-…`), żeby usuwanie nie sięgnęło po logo ani cudze pliki.
 */
export function badgeBgStoragePath(eventId: string, url: string | null): string | null {
  if (!url) return null;
  const at = url.indexOf(PUBLIC_PREFIX);
  if (at === -1) return null;
  let path: string;
  try {
    path = decodeURIComponent(url.slice(at + PUBLIC_PREFIX.length).split(/[?#]/)[0]);
  } catch {
    return null;
  }
  if (path.includes("..") || path.includes("//")) return null;
  return path.startsWith(`${eventId}/badge-bg-`) ? path : null;
}
