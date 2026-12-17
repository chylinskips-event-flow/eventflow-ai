import { NextResponse, type NextRequest } from "next/server";
import { getCustomDomainRoute, getEventRouteStatus, updateSession } from "@/lib/supabase/middleware";
import { EVENT_PATH_HEADER } from "@/lib/event-path-header";
import { isCustomEventHost } from "@/lib/custom-domain-core";
import { eventPublicPath, isShortEventSlug } from "@/lib/slug";

const ROOT_DOMAIN = process.env.ROOT_DOMAIN ?? "eventro.pl";

// Znacznik „już przepisane” z losową wartością tej instancji: nagłówek x-mw-rewritten wysłany
// przez klienta nie może wyłączyć przepisywania domeny wydarzenia (i pokazać panelu na jego hoście).
const REWRITE_MARK = crypto.randomUUID();

// Subdomeny zarezerwowane — nie są slugami eventów.
const RESERVED = new Set([
  "www", "admin", "app", "api", "mail", "send", "rsend",
  "autoconfig", "autodiscover", "static", "assets", "cdn",
  "_domainkey", "resend",
]);

export async function middleware(request: NextRequest) {
  const host = (request.headers.get("host") ?? "").split(":")[0];
  const { pathname } = request.nextUrl;
  // Ścieżkę strony wydarzenia ustawia tylko middleware (poniżej) — nigdy nie bierzemy jej od klienta.
  setRequestHeader(request, EVENT_PATH_HEADER, null);

  // Guard: jeśli żądanie już zostało przepisane, nie rób tego ponownie.
  // /robots.txt nie jest przepisywany — subdomena wydarzenia dostaje te same reguły co apex
  // (wyłączone ścieżki z tokenem), zamiast 404 = „indeksuj wszystko”.
  if (request.headers.get("x-mw-rewritten") !== REWRITE_MARK && pathname !== "/robots.txt") {
    const isEventSubdomain =
      host !== ROOT_DOMAIN &&
      host !== `www.${ROOT_DOMAIN}` &&
      !host.endsWith(".vercel.app") &&
      !host.includes("localhost") &&
      host.endsWith(`.${ROOT_DOMAIN}`);

    // Własna domena wydarzenia (np. konferencja.firma.pl) → strona wydarzenia, jak subdomena.
    if (isCustomEventHost(host, ROOT_DOMAIN)) {
      const route = await getCustomDomainRoute(host);
      if (route.kind === "event") return rewriteToEvent(request, route.slug, pathname);
      // Brak wydarzenia dla tej domeny (nieznana, bez potwierdzonej własności, usunięta) — nigdy
      // nie pokazujemy platformy (panelu, logowania) pod cudzą domeną.
      return eventUnavailable(request);
    }

    if (isEventSubdomain) {
      const sub = host.slice(0, host.length - ROOT_DOMAIN.length - 1);

      if (!RESERVED.has(sub)) {
        const status = await getEventRouteStatus(sub);
        if (status.kind === "suspended") return eventUnavailable(request);
        // Dawny adres wydarzenia: subdomeny już nie ma w Vercelu, więc kierujemy na adres główny,
        // który działa zawsze.
        if (status.kind === "redirect") {
          const target = new URL(`https://${ROOT_DOMAIN}/e/${status.slug}${pathname === "/" ? "" : pathname}`);
          target.search = request.nextUrl.search;
          return NextResponse.redirect(target, 307);
        }

        return rewriteToEvent(request, sub, pathname);
      }
    }

    // Krótki adres wydarzenia na domenie platformy: eventro.pl/{slug}/… → /e/{slug}/…. Pierwszy
    // segment musi być poprawnym adresem spoza listy zarezerwowanej (ścieżki aplikacji, katalogi
    // public/ i zapas na przyszłe strony), więc strony Eventro nigdy nie są przechwytywane.
    // Nieznany adres kończy się zwykłą stroną 404 strony wydarzenia.
    const shortMatch = /^\/([^/]+)(\/.*)?$/.exec(pathname);
    if (shortMatch && isShortEventSlug(shortMatch[1])) {
      const slug = shortMatch[1];
      const status = await getEventRouteStatus(slug);
      if (status.kind === "suspended") return eventUnavailable(request);
      if (status.kind === "redirect") {
        const target = request.nextUrl.clone();
        target.pathname = `${eventPublicPath(status.slug)}${shortMatch[2] ?? ""}`;
        return NextResponse.redirect(target, 307);
      }
      return rewriteToEvent(request, slug, shortMatch[2] ?? "/");
    }
  }

  // Zawieszony event (panel operatora) — publiczne ścieżki /e/{slug}/… zwracają 404.
  // Dawny adres (po zmianie sluga) — przekierowanie na bieżący, z resztą ścieżki i parametrami.
  // 307, nie 308: organizator może wrócić do starego adresu, a stałe przekierowanie zostałoby
  // w pamięci przeglądarki i zapętliło stronę.
  const eventMatch = /^\/e\/([^/]+)(\/.*)?$/.exec(pathname);
  if (eventMatch) {
    const status = await getEventRouteStatus(safeDecode(eventMatch[1]));
    if (status.kind === "suspended") return eventUnavailable(request);
    if (status.kind === "redirect") {
      const target = request.nextUrl.clone();
      target.pathname = `/e/${status.slug}${eventMatch[2] ?? ""}`;
      return NextResponse.redirect(target, 307);
    }
    // Stan „ok” bywa zapamiętany (do 30 s): gdy wydarzenie właśnie zmieniło adres, layout przekierowuje
    // sam (redirectIfEventRenamed) i do tego potrzebuje pełnej ścieżki z parametrami.
    setRequestHeader(request, EVENT_PATH_HEADER, `${pathname}${request.nextUrl.search}`);
    // Gość bez sesji Supabase albo beacon statystyk — bez odświeżania sesji (wynik byłby ten sam).
    if (!needsSessionRefresh(request, pathname)) return NextResponse.next({ request });
  }

  // Domyślne: odświeżenie sesji Supabase + redirect /admin dla niezalogowanych.
  return await updateSession(request);
}

function setRequestHeader(request: NextRequest, name: string, value: string | null) {
  try {
    if (value === null) request.headers.delete(name);
    else request.headers.set(name, value);
  } catch {
    // nagłówki tylko do odczytu — bez ścieżki layout przekieruje na stronę główną wydarzenia
  }
}

/** Adres wydarzenia bez /e/{slug} (subdomena, własna domena) → wewnętrzna ścieżka /e/{slug}/…. */
async function rewriteToEvent(request: NextRequest, slug: string, pathname: string) {
  const rewriteUrl = request.nextUrl.clone();
  // "/" → "/e/{slug}", "/register" → "/e/{slug}/register", itd. Ścieżka już z /e/{slug}
  // (stary link skopiowany z adresu eventro.pl) zostaje bez podwójnego prefiksu.
  // search (query string) jest zachowany przez clone() — pathname go nie dotyka.
  const prefix = `/e/${slug}`;
  const alreadyPrefixed = pathname === prefix || pathname.startsWith(`${prefix}/`);
  rewriteUrl.pathname = alreadyPrefixed ? pathname : `${prefix}${pathname === "/" ? "" : pathname}`;

  // Przekazujemy nagłówek loop-guard do przepisanego żądania.
  const forwardHeaders = new Headers(request.headers);
  forwardHeaders.set("x-mw-rewritten", REWRITE_MARK);

  const rewriteResponse = NextResponse.rewrite(rewriteUrl, {
    request: { headers: forwardHeaders },
  });

  // Gość bez sesji Supabase albo beacon statystyk — nie ma czego odświeżać ani kopiować.
  if (!needsSessionRefresh(request, rewriteUrl.pathname)) return rewriteResponse;

  // Propaguj cookies z updateSession (np. odświeżony Supabase session token)
  // na odpowiedź rewrite — inaczej byłyby zgubione, bo to osobna Response.
  const sessionResponse = await updateSession(request);
  sessionResponse.headers.getSetCookie().forEach((setCookie) => {
    rewriteResponse.headers.append("Set-Cookie", setCookie);
  });

  return rewriteResponse;
}

/**
 * Czy żądanie strony wydarzenia (ścieżka /e/{slug}/…) wymaga updateSession.
 * - Bez ciasteczka sb-* nie ma sesji do odświeżenia: updateSession zwróciłby zwykłe NextResponse.next()
 *   bez ciasteczek (trasy wydarzenia nie przekierowują niezalogowanych), a tworzy klienta Supabase.
 * - POST …/visit (beacon statystyk) nie korzysta z sesji Supabase; status wydarzenia sprawdza sam
 *   route handler (published/live), a zawieszenie i dawny adres — getEventRouteStatus powyżej.
 */
function needsSessionRefresh(request: NextRequest, eventPath: string): boolean {
  if (request.method === "POST" && /^\/e\/[^/]+\/visit\/?$/.test(eventPath)) return false;
  return request.cookies.getAll().some((c) => c.name.startsWith("sb-"));
}

/** Przepisanie na nieistniejącą ścieżkę → standardowa strona 404 (bez ujawniania powodu). */
function eventUnavailable(request: NextRequest) {
  const url = request.nextUrl.clone();
  url.pathname = "/_event-unavailable";
  url.search = "";
  return NextResponse.rewrite(url);
}

export const config = {
  matcher: [
    "/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)",
  ],
};

function safeDecode(value: string) {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}
