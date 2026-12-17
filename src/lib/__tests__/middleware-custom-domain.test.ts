import { beforeEach, describe, expect, it, vi } from "vitest";

// Własna domena wydarzenia w middleware: przepisanie na /e/{slug}, 404 dla usuniętego/zawieszonego,
// domeny platformy bez zapytania o własną domenę.

const route = vi.fn<(host: string) => Promise<{ kind: string; slug?: string }>>(async () => ({ kind: "none" }));
vi.mock("@/lib/supabase/middleware", () => ({
  getCustomDomainRoute: (host: string) => route(host),
  getEventRouteStatus: async () => ({ kind: "ok" }),
  isEventSuspended: async () => false,
  updateSession: async () => {
    const res = new Response(null, { headers: { "x-session": "1" } });
    res.headers.append("Set-Cookie", "sb=1; Path=/");
    return res;
  },
}));

const { proxy: middleware } = await import("../../../proxy");
const { NextRequest } = await import("next/server");

const req = (url: string) => new NextRequest(url, { headers: { host: new URL(url).host } });
const rewriteOf = (res: Response) => res.headers.get("x-middleware-rewrite");

beforeEach(() => route.mockClear());

describe("middleware — własna domena", () => {
  it("strona główna i podstrony domeny → /e/{slug}/… z zachowaniem parametrów i ciasteczek sesji", async () => {
    route.mockResolvedValue({ kind: "event", slug: "forum-2027" });
    // Z sesją Supabase (ciasteczko sb-*) — odświeżone ciasteczka trafiają na odpowiedź rewrite.
    const home = await middleware(
      new NextRequest("https://konferencja.firma.pl/", { headers: { host: "konferencja.firma.pl", cookie: "sb-x-auth-token=t" } }),
    );
    expect(rewriteOf(home)).toBe("https://konferencja.firma.pl/e/forum-2027");
    expect(home.headers.getSetCookie()).toContain("sb=1; Path=/");
    const agenda = await middleware(req("https://konferencja.firma.pl/agenda?dzien=2"));
    expect(rewriteOf(agenda)).toBe("https://konferencja.firma.pl/e/forum-2027/agenda?dzien=2");
    expect(route).toHaveBeenCalledWith("konferencja.firma.pl");
    const old = await middleware(req("https://konferencja.firma.pl/e/forum-2027/agenda"));
    expect(rewriteOf(old)).toBe("https://konferencja.firma.pl/e/forum-2027/agenda");
  });

  it("usunięte albo zawieszone wydarzenie → 404", async () => {
    route.mockResolvedValue({ kind: "unavailable" });
    const res = await middleware(req("https://konferencja.firma.pl/"));
    expect(rewriteOf(res)).toBe("https://konferencja.firma.pl/_event-unavailable");
  });

  it("nieznana albo niepotwierdzona domena → strona „niedostępne”, nigdy panel platformy", async () => {
    route.mockResolvedValue({ kind: "none" });
    expect(rewriteOf(await middleware(req("https://inna.firma.pl/")))).toBe("https://inna.firma.pl/_event-unavailable");
    expect(rewriteOf(await middleware(req("https://inna.firma.pl/admin")))).toBe("https://inna.firma.pl/_event-unavailable");
  });

  it("domeny platformy nie pytają o własną domenę", async () => {
    await middleware(req("https://eventro.pl/cennik"));
    await middleware(req("https://www.eventro.pl/"));
    await middleware(req("https://eventro-git-main.vercel.app/"));
    expect(route).not.toHaveBeenCalled();
  });
});
