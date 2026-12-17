import { afterEach, describe, expect, it, vi } from "vitest";

// Przekierowanie z dawnego adresu wydarzenia: middleware (ścieżka, parametry, subdomena, 307)
// oraz odczyt stanu trasy z funkcji event_route_status (z powrotem do is_event_suspended,
// gdy funkcji jeszcze nie ma).

process.env.NEXT_PUBLIC_SUPABASE_URL = "https://db.example";
process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = "anon-key";

afterEach(() => vi.unstubAllGlobals());

describe("getEventRouteStatus", async () => {
  const { getEventRouteStatus, readEventRouteStatus, __resetEventRouteCacheForTests } = await import("@/lib/supabase/middleware");
  afterEach(() => __resetEventRouteCacheForTests());

  it("woła event_route_status i rozpoznaje przekierowanie", async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify("redirect:nowy-adres")));
    vi.stubGlobal("fetch", fetchMock);
    expect(await getEventRouteStatus("stary")).toEqual({ kind: "redirect", slug: "nowy-adres" });
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://db.example/rest/v1/rpc/event_route_status");
    expect(JSON.parse(String(init.body))).toEqual({ p_slug: "stary" });
  });

  it("zawieszenie i zwykły adres", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify("suspended"))));
    expect(await getEventRouteStatus("x")).toEqual({ kind: "suspended" });
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify("ok"))));
    expect(await getEventRouteStatus("y")).toEqual({ kind: "ok" });
  });

  it("niepoprawny cel przekierowania jest ignorowany", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify("redirect://evil.example"))));
    expect(await getEventRouteStatus("x")).toEqual({ kind: "ok" });
    __resetEventRouteCacheForTests();
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify("redirect:x"))));
    expect(await getEventRouteStatus("x")).toEqual({ kind: "ok" });
  });

  it("odpowiedź pamiętana 30 s: kolejne żądania tego adresu nie pytają bazy", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      const fetchMock = vi.fn(async () => new Response(JSON.stringify("ok")));
      vi.stubGlobal("fetch", fetchMock);
      expect(await getEventRouteStatus("pamiec")).toEqual({ kind: "ok" });
      expect(await getEventRouteStatus("pamiec")).toEqual({ kind: "ok" });
      expect(fetchMock).toHaveBeenCalledTimes(1);
      vi.setSystemTime(Date.now() + 31_000);
      vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify("suspended"))));
      expect(await getEventRouteStatus("pamiec")).toEqual({ kind: "suspended" });
    } finally {
      vi.useRealTimers();
    }
  });

  it("przekierowanie nie jest pamiętane (szybka zmiana adresu tam i z powrotem nie zapętla)", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify("redirect:b"))));
    expect(await getEventRouteStatus("a")).toEqual({ kind: "redirect", slug: "b" });
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify("ok"))));
    expect(await getEventRouteStatus("a")).toEqual({ kind: "ok" });
  });

  it("readEventRouteStatus pyta zawsze świeżo (strona po zmianie adresu)", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify("ok"))));
    expect(await getEventRouteStatus("stary2")).toEqual({ kind: "ok" });
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify("redirect:nowy2"))));
    expect(await getEventRouteStatus("stary2")).toEqual({ kind: "ok" });
    expect(await readEventRouteStatus("stary2")).toEqual({ kind: "redirect", slug: "nowy2" });
  });

  it("wynik awaryjny (błąd bazy) nie jest pamiętany", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => { throw new Error("down"); }));
    expect(await getEventRouteStatus("awaria")).toEqual({ kind: "ok" });
    const fetchMock = vi.fn(async () => new Response(JSON.stringify("suspended")));
    vi.stubGlobal("fetch", fetchMock);
    expect(await getEventRouteStatus("awaria")).toEqual({ kind: "suspended" });
    expect(fetchMock).toHaveBeenCalled();
  });

  it("brak funkcji (404) → samo sprawdzenie zawieszenia", async () => {
    const fetchMock = vi.fn(async (url: string) =>
      url.endsWith("/event_route_status") ? new Response("not found", { status: 404 }) : new Response("true"),
    );
    vi.stubGlobal("fetch", fetchMock);
    expect(await getEventRouteStatus("x")).toEqual({ kind: "suspended" });
    expect(fetchMock.mock.calls.map((c) => c[0])).toContain("https://db.example/rest/v1/rpc/is_event_suspended");
  });

  it("równoczesne chybienia tego samego adresu → jedno zapytanie do bazy", async () => {
    let release!: () => void;
    const gate = new Promise<void>((resolve) => (release = resolve));
    const fetchMock = vi.fn(async () => {
      await gate;
      return new Response(JSON.stringify("suspended"));
    });
    vi.stubGlobal("fetch", fetchMock);
    const all = Promise.all([getEventRouteStatus("fala"), getEventRouteStatus("fala"), getEventRouteStatus("fala")]);
    // Inny adres w tym samym czasie ma własne zapytanie.
    const other = getEventRouteStatus("inny");
    release();
    expect(await all).toEqual([{ kind: "suspended" }, { kind: "suspended" }, { kind: "suspended" }]);
    expect(await other).toEqual({ kind: "suspended" });
    expect(fetchMock).toHaveBeenCalledTimes(2);
    // Po odpowiedzi wynik jest w pamięci 30 s — kolejne żądanie nie pyta bazy.
    expect(await getEventRouteStatus("fala")).toEqual({ kind: "suspended" });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("wspólne zapytanie zakończone błędem: wszyscy czekający dostają wynik awaryjny, nic nie zostaje w pamięci", async () => {
    let fail!: () => void;
    const gate = new Promise<void>((resolve) => (fail = resolve));
    const fetchMock = vi.fn(async (url: string) => {
      if (url.endsWith("/is_event_suspended")) return new Response("false");
      await gate;
      throw new Error("down");
    });
    vi.stubGlobal("fetch", fetchMock);
    const both = Promise.all([getEventRouteStatus("blad"), getEventRouteStatus("blad")]);
    fail();
    expect(await both).toEqual([{ kind: "ok" }, { kind: "ok" }]);
    expect(fetchMock.mock.calls.filter((c) => String(c[0]).endsWith("/event_route_status"))).toHaveLength(1);
    // Następne żądanie pyta bazę od nowa (błąd nie jest ani pamiętany, ani współdzielony dłużej).
    const fresh = vi.fn(async () => new Response(JSON.stringify("suspended")));
    vi.stubGlobal("fetch", fresh);
    expect(await getEventRouteStatus("blad")).toEqual({ kind: "suspended" });
    expect(fresh).toHaveBeenCalledTimes(1);
  });

  it("przekierowanie współdzielone tylko w trakcie zapytania, potem pytamy od nowa", async () => {
    let release!: () => void;
    const gate = new Promise<void>((resolve) => (release = resolve));
    const fetchMock = vi.fn(async () => {
      await gate;
      return new Response(JSON.stringify("redirect:nowe"));
    });
    vi.stubGlobal("fetch", fetchMock);
    const both = Promise.all([getEventRouteStatus("stare"), getEventRouteStatus("stare")]);
    release();
    expect(await both).toEqual([{ kind: "redirect", slug: "nowe" }, { kind: "redirect", slug: "nowe" }]);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify("ok"))));
    expect(await getEventRouteStatus("stare")).toEqual({ kind: "ok" });
  });
});

describe("middleware: dawny adres", async () => {
  const route = { status: { kind: "ok" } as { kind: string; slug?: string } };
  vi.doMock("@/lib/supabase/middleware", () => ({
    getEventRouteStatus: async () => route.status,
    updateSession: async () => new Response(null, { headers: { "x-session": "1" } }),
  }));
  const { proxy: middleware } = await import("../../../proxy");
  const { NextRequest } = await import("next/server");

  it("przekierowuje /e/{stary}/… na /e/{nowy}/… z parametrami (307)", async () => {
    route.status = { kind: "redirect", slug: "nowy" };
    const res = await middleware(new NextRequest("https://eventro.pl/e/stary/a/token123?x=1"));
    expect(res.status).toBe(307);
    expect(res.headers.get("location")).toBe("https://eventro.pl/e/nowy/a/token123?x=1");
  });

  it("sam adres strony wydarzenia", async () => {
    route.status = { kind: "redirect", slug: "nowy" };
    const res = await middleware(new NextRequest("https://eventro.pl/e/stary"));
    expect(res.headers.get("location")).toBe("https://eventro.pl/e/nowy");
  });

  it("dawna subdomena → adres główny", async () => {
    route.status = { kind: "redirect", slug: "nowy" };
    const res = await middleware(new NextRequest("https://stary.eventro.pl/register?ref=mail", { headers: { host: "stary.eventro.pl" } }));
    expect(res.status).toBe(307);
    expect(res.headers.get("location")).toBe("https://eventro.pl/e/nowy/register?ref=mail");
  });

  it("bieżący adres przechodzi dalej", async () => {
    route.status = { kind: "ok" };
    // Z sesją Supabase (ciasteczko sb-*) — odświeżenie sesji jak dotąd.
    const res = await middleware(new NextRequest("https://eventro.pl/e/nowy", { headers: { cookie: "sb-x-auth-token=t" } }));
    expect(res.headers.get("x-session")).toBe("1");
  });
});

