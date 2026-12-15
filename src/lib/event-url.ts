import { isCustomEventHost } from "@/lib/custom-domain-core";
import { eventPublicPath } from "@/lib/slug";

/**
 * Buduje publiczny URL wydarzenia — krótki adres {rootDomain}/{slug} (middleware przepisuje go na
 * /e/{slug}). Adres zarezerwowany (np. sprzed rozszerzenia listy) zostaje pod /e/{slug}.
 * - Jeśli NEXT_PUBLIC_ROOT_DOMAIN jest ustawiony → apex: https://{rootDomain}/{slug}
 * - Inaczej (dev, preview bez env) → {origin}/{slug}
 * Dawne linki /e/{slug} działają bez zmian.
 *
 * Używaj do wszystkich linków wychodzących: „Udostępnij”, kopiowanie linku,
 * QR kontaktu, kanoniczny adres, powrót z płatności, maile. Subdomena
 * {slug}.{rootDomain} może nie być podpięta do Vercela (limit planu, błąd
 * addDomain), a adres apex działa zawsze. Subdomena jest pokazywana tylko jako
 * dodatkowy adres w Ustawieniach, gdy jest zweryfikowana; middleware dalej ją
 * obsługuje, więc stare linki na subdomenę działają, gdy zostanie podpięta.
 *
 * Działa server-side (origin z getOrigin(headers())) i client-side
 * (origin z window.location.origin) — NEXT_PUBLIC_ jest wbudowany w bundle.
 */
export function buildEventApexUrl(slug: string, origin: string): string {
  const rootDomain = process.env.NEXT_PUBLIC_ROOT_DOMAIN;
  if (rootDomain) {
    return `https://${rootDomain}${eventPublicPath(slug)}`;
  }
  return `${origin}${eventPublicPath(slug)}`;
}

/**
 * Zwraca prefiks ścieżki dla wewnętrznych linków eventu.
 * - Na subdomenie eventu ({slug}.{rootDomain}) albo jego własnej domenie → '' (adres już implikuje event)
 * - Inaczej → krótka ścieżka '/{slug}' (adres zarezerwowany: '/e/{slug}')
 *
 * Użyj tego jako `basePath` w komponentach klienckich (BottomNav itp.).
 */
export function buildEventBasePath(slug: string, origin: string): string {
  const rootDomain = process.env.NEXT_PUBLIC_ROOT_DOMAIN;
  if (rootDomain) {
    try {
      const hostname = new URL(origin).hostname;
      if (hostname === `${slug}.${rootDomain}`) return "";
      // Własna domena wydarzenia (middleware przepisuje ją na /e/{slug}) — jak subdomena.
      if (isCustomEventHost(hostname, rootDomain)) return "";
    } catch {
      // ignore
    }
  }
  return eventPublicPath(slug);
}

/**
 * Buduje ścieżkę wewnętrznego linku eventu świadomą subdomeny.
 * - Na subdomenie eventu → `path` (bez prefiksu /e/{slug})
 * - Inaczej → `/{slug}${path}` (adres zarezerwowany: `/e/{slug}${path}`)
 *
 * Przykład: buildEventInternalPath('cyber-hr', '/register', origin)
 *   → '/register' (subdomena) lub '/cyber-hr/register' (apex/dev)
 */
export function buildEventInternalPath(slug: string, path: string, origin: string): string {
  return buildEventBasePath(slug, origin) + path;
}
