import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { receptionCanOpen } from "@/lib/org-roles";
import { aalFromAccessToken, needsSecondFactor, requiresSecondFactor, secondFactorPath } from "@/lib/mfa-core";

export async function updateSession(request: NextRequest) {
  let supabaseResponse = NextResponse.next({ request });

  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll() {
          return request.cookies.getAll();
        },
        setAll(cookiesToSet) {
          cookiesToSet.forEach(({ name, value }) =>
            request.cookies.set(name, value),
          );
          supabaseResponse = NextResponse.next({ request });
          cookiesToSet.forEach(({ name, value, options }) =>
            supabaseResponse.cookies.set(name, value, options),
          );
        },
      },
    },
  );

  // IMPORTANT: avoid writing logic between createServerClient and
  // supabase.auth.getUser(). A simple mistake could make it very hard
  // to debug issues with users being randomly logged out.
  const {
    data: { user },
  } = await supabase.auth.getUser();

  const pathname = request.nextUrl.pathname;

  if (!user && (pathname.startsWith("/admin") || pathname === "/onboarding")) {
    const url = request.nextUrl.clone();
    url.pathname = "/login";
    return NextResponse.redirect(url);
  }

  // Weryfikacja dwuetapowa: konto z 2FA bez kodu w tej sesji (aal1) nie wejdzie do panelu ani akcji.
  // Składniki z getUser (świeże z serwera Auth), poziom sesji z tokenu.
  if (user && requiresSecondFactor(pathname)) {
    // Token z ciasteczek właśnie sprawdził getUser — poziom sesji czytamy z niego bez kolejnego zapytania.
    const { data: session } = await supabase.auth.getSession();
    if (needsSecondFactor(user.factors, aalFromAccessToken(session.session?.access_token))) {
      return NextResponse.redirect(new URL(secondFactorPath(pathname + request.nextUrl.search), request.url));
    }
  }

  // Panel operatora: rola sprawdzana na każdej stronie/akcji (404 bez roli) — tu nie wymagamy
  // organizacji ani nie sprawdzamy zawieszenia konta organizatora.
  const isPlatformPanel =
    pathname === "/admin/platform" || pathname.startsWith("/admin/platform/");

  if (user && pathname.startsWith("/admin") && !isPlatformPanel) {
    // Organizacja i zawieszenie konta równolegle (oba zależą tylko od użytkownika).
    // Organizacja: własna (właściciel) albo ta, do której konto należy jako członek zespołu.
    const [{ data: orgRows }, { data: suspended, error: suspendedError }] = await Promise.all([
      supabase.rpc("current_user_org_role"),
      // Zawieszone konto (panel operatora) — brak dostępu do panelu i akcji organizatora.
      supabase.rpc("is_current_user_suspended"),
    ]);

    const membership = (orgRows as { organization_id: string; role: string }[] | null)?.[0];
    if (!membership) {
      const url = request.nextUrl.clone();
      url.pathname = "/onboarding";
      return NextResponse.redirect(url);
    }

    // Recepcja widzi tylko listę wydarzeń, recepcję i swoje konto (resztę i tak odcina kod stron).
    if (membership.role === "reception" && !receptionCanOpen(pathname)) {
      const url = request.nextUrl.clone();
      url.pathname = "/admin";
      url.search = "";
      return NextResponse.redirect(url);
    }

    if (suspendedError) {
      console.warn(
        "[middleware] suspension check failed",
        JSON.stringify({ code: suspendedError.code, message: suspendedError.message }),
      );
    }
    if (suspended === true) {
      const url = request.nextUrl.clone();
      url.pathname = "/suspended";
      url.search = "";
      return NextResponse.redirect(url);
    }
  }

  if (user && pathname === "/onboarding") {
    const { data: suspended, error: suspendedError } = await supabase.rpc(
      "is_current_user_suspended",
    );
    if (suspendedError) {
      console.warn(
        "[middleware] suspension check failed",
        JSON.stringify({ code: suspendedError.code, message: suspendedError.message }),
      );
    }
    if (suspended === true) {
      const url = request.nextUrl.clone();
      url.pathname = "/suspended";
      url.search = "";
      return NextResponse.redirect(url);
    }
  }

  // IMPORTANT: you *must* return the supabaseResponse object as it is.
  // If you're creating a new response object, make sure to:
  // 1. Pass the request in it: NextResponse.next({ request })
  // 2. Copy over the cookies: response.cookies.setAll(supabaseResponse.cookies.getAll())
  // 3. Change the myNewResponse object, not the supabaseResponse object
  return supabaseResponse;
}

/**
 * Czy publiczna strona eventu jest zawieszona (event lub jego organizacja).
 * Funkcja SQL zwraca wyłącznie boolean. Błąd → false (nie wyłączamy stron przez awarię).
 */
export type EventRouteStatus =
  | { kind: "ok" }
  | { kind: "suspended" }
  | { kind: "redirect"; slug: string };

/** Poprawny slug docelowy z bazy (ta sama reguła co validateSlug: małe litery, cyfry, myślniki). */
const REDIRECT_SLUG = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;

const ROUTE_CACHE_TTL_MS = 30_000;
const ROUTE_CACHE_MAX = 500;
const routeCache = new Map<string, { value: EventRouteStatus; expires: number }>();
// Trwające zapytania o stan trasy (po jednym na adres) — wpis żyje tylko do odpowiedzi bazy.
const routeInFlight = new Map<string, Promise<EventRouteStatus>>();

/** Tylko testy: czyści pamięć stanu tras między przypadkami. */
export function __resetEventRouteCacheForTests(): void {
  routeCache.clear();
  routeInFlight.clear();
}

function rememberRoute(slug: string, value: EventRouteStatus): EventRouteStatus {
  // Ograniczony rozmiar (każdy nieznany adres dodaje wpis): najpierw wygasłe, potem najstarsze.
  if (routeCache.size >= ROUTE_CACHE_MAX) {
    const now = Date.now();
    for (const [k, v] of routeCache) if (v.expires <= now) routeCache.delete(k);
    while (routeCache.size >= ROUTE_CACHE_MAX) routeCache.delete(routeCache.keys().next().value as string);
  }
  routeCache.set(slug, { value, expires: Date.now() + ROUTE_CACHE_TTL_MS });
  return value;
}

/**
 * Stan trasy /e/{slug} jednym zapytaniem: zawieszenie albo przekierowanie z dawnego adresu
 * (event_route_status). Gdy funkcji jeszcze nie ma albo baza nie odpowiada, wracamy do samego
 * sprawdzenia zawieszenia — przekierowań wtedy nie ma, a strony działają jak dotąd.
 *
 * Wynik „ok” i „zawieszone” pamiętamy 30 s w pamięci instancji middleware (jak getCustomDomainRoute):
 * middleware działa przy każdym żądaniu /e/… (strony, odświeżanie sesji co 10 s, akcje, beacon), a odpowiedź
 * jest ta sama dla wszystkich. Zawieszenie działa więc najpóźniej po ok. 30 s. Przekierowań (dawne adresy,
 * rzadki ruch) nie pamiętamy — szybka zmiana adresu tam i z powrotem nie może zapętlić przekierowań.
 * Adres zapamiętany jako „ok”, który właśnie przestał istnieć, obsługuje strona: przy braku wydarzenia
 * pyta świeżo (readEventRouteStatus) i przekierowuje. Wyniku awaryjnego (błąd bazy) nie pamiętamy.
 *
 * Równoczesne chybienia dla tego samego adresu (fala żądań na zimnej instancji, wygaśnięcie wpisu)
 * czekają na jedno zapytanie zamiast wysyłać każde własne. Wspólny jest tylko wynik tego jednego
 * zapytania — po jego zakończeniu wpis znika, więc błąd ani przekierowanie nie zostają na dłużej.
 */
export function getEventRouteStatus(slug: string): Promise<EventRouteStatus> {
  const cached = routeCache.get(slug);
  if (cached && cached.expires > Date.now()) return Promise.resolve(cached.value);
  const pending = routeInFlight.get(slug);
  if (pending) return pending;
  const request = (async () => {
    try {
      const { status, remember } = await queryEventRouteStatus(slug);
      return remember && status.kind !== "redirect" ? rememberRoute(slug, status) : status;
    } finally {
      routeInFlight.delete(slug);
    }
  })();
  routeInFlight.set(slug, request);
  return request;
}

/** Ten sam stan trasy bez pamięci — dla stron, gdy wydarzenia o tym adresie nie ma. */
export async function readEventRouteStatus(slug: string): Promise<EventRouteStatus> {
  return (await queryEventRouteStatus(slug)).status;
}

async function queryEventRouteStatus(slug: string): Promise<{ status: EventRouteStatus; remember: boolean }> {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !key || !slug) return { status: { kind: "ok" }, remember: false };
  try {
    const res = await fetch(`${url}/rest/v1/rpc/event_route_status`, {
      method: "POST",
      headers: {
        apikey: key,
        Authorization: `Bearer ${key}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ p_slug: slug }),
      cache: "no-store",
    });
    if (!res.ok) return { status: await fallbackStatus(slug), remember: false };
    const value: unknown = await res.json();
    if (value === "suspended") return { status: { kind: "suspended" }, remember: true };
    if (typeof value === "string" && value.startsWith("redirect:")) {
      const target = value.slice("redirect:".length);
      if (REDIRECT_SLUG.test(target) && target !== slug) return { status: { kind: "redirect", slug: target }, remember: true };
    }
    return { status: { kind: "ok" }, remember: true };
  } catch {
    return { status: await fallbackStatus(slug), remember: false };
  }
}

async function fallbackStatus(slug: string): Promise<EventRouteStatus> {
  return (await isEventSuspended(slug)) ? { kind: "suspended" } : { kind: "ok" };
}

export async function isEventSuspended(slug: string): Promise<boolean> {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !key || !slug) return false;
  try {
    const res = await fetch(`${url}/rest/v1/rpc/is_event_suspended`, {
      method: "POST",
      headers: {
        apikey: key,
        Authorization: `Bearer ${key}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ p_slug: slug }),
      cache: "no-store",
    });
    if (!res.ok) return false;
    return (await res.json()) === true;
  } catch {
    return false;
  }
}

export type CustomDomainRoute = { kind: "event"; slug: string } | { kind: "unavailable" } | { kind: "none" };

const DOMAIN_CACHE_TTL_MS = 60_000;
const DOMAIN_CACHE_MAX = 500;
const domainCache = new Map<string, { value: CustomDomainRoute; expires: number }>();

/**
 * Własna domena wydarzenia → slug (RPC event_slug_for_domain, klucz anon). Krótki cache w pamięci
 * instancji (60 s), żeby każde żądanie strony nie pytało bazy. Błąd bazy = „none” (zwykła strona).
 */
export async function getCustomDomainRoute(host: string): Promise<CustomDomainRoute> {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !key || !host) return { kind: "none" };
  const cached = domainCache.get(host);
  if (cached && cached.expires > Date.now()) return cached.value;
  let value: CustomDomainRoute = { kind: "none" };
  try {
    const res = await fetch(`${url}/rest/v1/rpc/event_slug_for_domain`, {
      method: "POST",
      headers: { apikey: key, Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      body: JSON.stringify({ p_domain: host }),
      cache: "no-store",
    });
    if (!res.ok) return { kind: "none" };
    const result: unknown = await res.json();
    if (result === "gone" || result === "suspended") value = { kind: "unavailable" };
    else if (typeof result === "string" && REDIRECT_SLUG.test(result)) value = { kind: "event", slug: result };
  } catch {
    return { kind: "none" };
  }
  // Ograniczony rozmiar: każdy nieznany nagłówek Host dodaje wpis — przy przepełnieniu
  // usuwamy wygasłe, a gdy to nie wystarczy, najstarsze.
  if (domainCache.size >= DOMAIN_CACHE_MAX) {
    const now = Date.now();
    for (const [k, v] of domainCache) if (v.expires <= now) domainCache.delete(k);
    while (domainCache.size >= DOMAIN_CACHE_MAX) domainCache.delete(domainCache.keys().next().value as string);
  }
  domainCache.set(host, { value, expires: Date.now() + DOMAIN_CACHE_TTL_MS });
  return value;
}
