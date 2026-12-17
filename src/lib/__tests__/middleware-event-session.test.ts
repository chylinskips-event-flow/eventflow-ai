import { beforeEach, describe, expect, it, vi } from "vitest";

// Trasy wydarzenia w middleware: updateSession tylko przy ciasteczku sesji Supabase (sb-*);
// beacon statystyk (POST …/visit) nigdy nie odświeża sesji, ale nadal przechodzi przez stan trasy.

const status = vi.fn<(slug: string) => Promise<{ kind: string; slug?: string }>>(async () => ({ kind: "ok" }));
const updateSession = vi.fn(async () => {
  const res = new Response(null, { headers: { "x-session": "1" } });
  res.headers.append("Set-Cookie", "sb-x-auth-token=nowy; Path=/");
  return res;
});
vi.mock("@/lib/supabase/middleware", () => ({
  getCustomDomainRoute: async () => ({ kind: "none" }),
  getEventRouteStatus: (slug: string) => status(slug),
  isEventSuspended: async () => false,
  updateSession: () => updateSession(),
}));

const { proxy: middleware } = await import("../../../proxy");
const { NextRequest } = await import("next/server");
const { EVENT_PATH_HEADER } = await import("@/lib/event-path-header");

const SB = "sb-x-auth-token=t";
const req = (url: string, init: { method?: string; cookie?: string } = {}) =>
  new NextRequest(url, {
    method: init.method ?? "GET",
    headers: { host: new URL(url).host, ...(init.cookie ? { cookie: init.cookie } : {}) },
  });
// Nagłówki żądania przekazane dalej przez NextResponse.next({ request }).
const forwardedPath = (res: Response) => res.headers.get(`x-middleware-request-${EVENT_PATH_HEADER}`);

beforeEach(() => {
  status.mockReset();
  status.mockResolvedValue({ kind: "ok" });
  updateSession.mockClear();
});

describe("middleware — sesja Supabase na trasach wydarzenia", () => {
  it("gość bez ciasteczka sb-* → bez updateSession, ścieżka wydarzenia nadal ustawiona", async () => {
    const res = await middleware(req("https://eventro.pl/e/konf/agenda?x=1", { cookie: "eventro_attendee=abc" }));
    expect(updateSession).not.toHaveBeenCalled();
    expect(res.headers.get("x-middleware-next")).toBe("1");
    expect(forwardedPath(res)).toBe("/e/konf/agenda?x=1");
    expect(status).toHaveBeenCalledWith("konf");
  });

  it("z ciasteczkiem sb-* → updateSession jak dotąd", async () => {
    const res = await middleware(req("https://eventro.pl/e/konf", { cookie: SB }));
    expect(updateSession).toHaveBeenCalledTimes(1);
    expect(res.headers.get("x-session")).toBe("1");
  });

  it("zawieszone i dawny adres działają także bez ciasteczka", async () => {
    status.mockResolvedValue({ kind: "suspended" });
    expect((await middleware(req("https://eventro.pl/e/konf"))).headers.get("x-middleware-rewrite")).toBe(
      "https://eventro.pl/_event-unavailable",
    );
    status.mockResolvedValue({ kind: "redirect", slug: "nowy" });
    const res = await middleware(req("https://eventro.pl/e/konf/agenda"));
    expect(res.status).toBe(307);
    expect(res.headers.get("location")).toBe("https://eventro.pl/e/nowy/agenda");
    expect(updateSession).not.toHaveBeenCalled();
  });

  it("inne ścieżki (panel) nadal zawsze przez updateSession", async () => {
    await middleware(req("https://eventro.pl/admin/events"));
    expect(updateSession).toHaveBeenCalledTimes(1);
  });

  it("przepisanie subdomeny/krótkiego adresu bez sb-* → bez updateSession i bez Set-Cookie", async () => {
    const sub = await middleware(req("https://konf.eventro.pl/agenda"));
    expect(sub.headers.get("x-middleware-rewrite")).toBe("https://konf.eventro.pl/e/konf/agenda");
    expect(sub.headers.getSetCookie()).toEqual([]);
    const short = await middleware(req("https://eventro.pl/konf/agenda"));
    expect(short.headers.get("x-middleware-rewrite")).toBe("https://eventro.pl/e/konf/agenda");
    expect(updateSession).not.toHaveBeenCalled();
  });

  it("przepisanie z sb-* → ciasteczka z updateSession na odpowiedzi rewrite", async () => {
    const res = await middleware(req("https://konf.eventro.pl/agenda", { cookie: SB }));
    expect(updateSession).toHaveBeenCalledTimes(1);
    expect(res.headers.getSetCookie()).toContain("sb-x-auth-token=nowy; Path=/");
  });
});

describe("middleware — beacon statystyk POST …/visit", () => {
  it("/e/{slug}/visit z sb-* → bez updateSession, stan trasy (zawieszenie) nadal sprawdzany", async () => {
    const res = await middleware(req("https://eventro.pl/e/konf/visit", { method: "POST", cookie: SB }));
    expect(updateSession).not.toHaveBeenCalled();
    expect(res.headers.get("x-middleware-next")).toBe("1");
    expect(status).toHaveBeenCalledWith("konf");

    status.mockResolvedValue({ kind: "suspended" });
    const suspended = await middleware(req("https://eventro.pl/e/konf/visit", { method: "POST", cookie: SB }));
    expect(suspended.headers.get("x-middleware-rewrite")).toBe("https://eventro.pl/_event-unavailable");
  });

  it("beacon na subdomenie (POST /visit) → bez updateSession", async () => {
    const res = await middleware(req("https://konf.eventro.pl/visit", { method: "POST", cookie: SB }));
    expect(res.headers.get("x-middleware-rewrite")).toBe("https://konf.eventro.pl/e/konf/visit");
    expect(updateSession).not.toHaveBeenCalled();
  });

  it("GET …/visit i POST na innej ścieżce z sb-* → updateSession jak dotąd", async () => {
    await middleware(req("https://eventro.pl/e/konf/visit", { cookie: SB }));
    await middleware(req("https://eventro.pl/e/konf/register", { method: "POST", cookie: SB }));
    await middleware(req("https://eventro.pl/e/konf/agenda/visit", { method: "POST", cookie: SB }));
    expect(updateSession).toHaveBeenCalledTimes(3);
  });
});
