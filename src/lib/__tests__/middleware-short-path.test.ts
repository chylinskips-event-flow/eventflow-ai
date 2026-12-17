import { beforeEach, describe, expect, it, vi } from "vitest";

// Krótki adres wydarzenia eventro.pl/{slug}/… w middleware: przepisanie na /e/{slug}/…, strony
// platformy bez zmian, dawny adres → przekierowanie na nowy krótki, zawieszone → 404.

const status = vi.fn<(slug: string) => Promise<{ kind: string; slug?: string }>>(async () => ({ kind: "ok" }));
vi.mock("@/lib/supabase/middleware", () => ({
  getCustomDomainRoute: async () => ({ kind: "none" }),
  getEventRouteStatus: (slug: string) => status(slug),
  isEventSuspended: async () => false,
  updateSession: async () => new Response(null, { headers: { "x-session": "1" } }),
}));

const { proxy: middleware } = await import("../../proxy");
const { NextRequest } = await import("next/server");

const req = (url: string) => new NextRequest(url, { headers: { host: new URL(url).host } });
const rewriteOf = (res: Response) => res.headers.get("x-middleware-rewrite");

beforeEach(() => {
  status.mockReset();
  status.mockResolvedValue({ kind: "ok" });
});

describe("middleware — krótki adres wydarzenia", () => {
  it("eventro.pl/{slug} i podstrony → /e/{slug}/… z parametrami", async () => {
    expect(rewriteOf(await middleware(req("https://eventro.pl/sbca")))).toBe("https://eventro.pl/e/sbca");
    expect(rewriteOf(await middleware(req("https://eventro.pl/sbca/agenda?dzien=2")))).toBe(
      "https://eventro.pl/e/sbca/agenda?dzien=2",
    );
    expect(status).toHaveBeenCalledWith("sbca");
  });

  it("działa też lokalnie i na Preview", async () => {
    expect(rewriteOf(await middleware(req("http://localhost:3000/sbca")))).toBe("http://localhost:3000/e/sbca");
    expect(rewriteOf(await middleware(req("https://eventro-git-x.vercel.app/sbca")))).toBe(
      "https://eventro-git-x.vercel.app/e/sbca",
    );
  });

  it("strony platformy i nazwy zarezerwowane nie są przechwytywane", async () => {
    for (const path of ["/", "/cennik", "/admin/events", "/login", "/e/sbca", "/api/v1/x", "/blog"]) {
      expect(rewriteOf(await middleware(req(`https://eventro.pl${path}`)))).toBeNull();
    }
    expect(status).not.toHaveBeenCalledWith("cennik");
    expect(status).not.toHaveBeenCalledWith("blog");
  });

  it("dawny adres → przekierowanie na nowy krótki adres z resztą ścieżki", async () => {
    status.mockResolvedValue({ kind: "redirect", slug: "sbca-2027" });
    const res = await middleware(req("https://eventro.pl/sbca/agenda?x=1"));
    expect(res.status).toBe(307);
    expect(res.headers.get("location")).toBe("https://eventro.pl/sbca-2027/agenda?x=1");
  });

  it("zawieszone wydarzenie → 404", async () => {
    status.mockResolvedValue({ kind: "suspended" });
    expect(rewriteOf(await middleware(req("https://eventro.pl/sbca")))).toBe("https://eventro.pl/_event-unavailable");
  });
});

describe("plik proxy (Next 16)", () => {
  it("ten sam matcher co dawny middleware i bez runtime (proxy działa zawsze na Node.js, runtime = błąd buildu)", async () => {
    const mod = await import("../../proxy");
    expect(mod.config).toEqual({
      matcher: ["/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)"],
    });
    expect("runtime" in mod).toBe(false);
    expect("middleware" in mod).toBe(false);
  });

  it("leży obok katalogu app (src/proxy.ts) — Next szuka go tylko tam; plik w katalogu głównym nie zostałby zarejestrowany", async () => {
    const { existsSync } = await import("node:fs");
    const { resolve } = await import("node:path");
    const root = resolve(__dirname, "../../..");
    expect(existsSync(resolve(root, "src/app"))).toBe(true);
    expect(existsSync(resolve(root, "src/proxy.ts"))).toBe(true);
    for (const stray of ["proxy.ts", "middleware.ts", "src/middleware.ts"]) {
      expect(existsSync(resolve(root, stray)), stray).toBe(false);
    }
  });
});
