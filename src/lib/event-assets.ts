// Pliki wydarzenia w buckecie event-logos (logo, tło identyfikatora) — czysta logika (bez bazy).

const PUBLIC_PREFIX = "/storage/v1/object/public/event-logos/";

/** Rodzaj pliku = przedrostek nazwy w katalogu wydarzenia: `<eventId>/logo-…`, `<eventId>/badge-bg-…`. */
export type EventAssetKind = "logo" | "badge-bg";

/**
 * Ścieżka pliku w buckecie event-logos z publicznego URL. Zwraca tylko pliki danego rodzaju
 * tego wydarzenia, żeby usuwanie nie sięgnęło po inny plik ani po pliki cudzego wydarzenia.
 */
export function eventAssetStoragePath(eventId: string, url: string | null, kind: EventAssetKind): string | null {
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
  return path.startsWith(`${eventId}/${kind}-`) ? path : null;
}

export const badgeBgStoragePath = (eventId: string, url: string | null) =>
  eventAssetStoragePath(eventId, url, "badge-bg");

export const eventLogoStoragePath = (eventId: string, url: string | null) =>
  eventAssetStoragePath(eventId, url, "logo");
