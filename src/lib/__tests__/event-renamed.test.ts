import { describe, expect, it, vi } from "vitest";

// Strona wydarzenia, które przed chwilą zmieniło adres: przekierowanie z tą samą podstroną i parametrami.

const route = { status: { kind: "ok" } as { kind: string; slug?: string } };
vi.mock("@/lib/supabase/middleware", () => ({ readEventRouteStatus: async () => route.status }));
vi.mock("next/navigation", () => ({
  redirect: (url: string) => {
    throw new Error(`REDIRECT:${url}`);
  },
}));

const { restOfEventPath, redirectIfEventRenamed, EVENT_PATH_HEADER } = await import("@/lib/event-renamed");
const ORIGIN = "https://eventro.pl";

describe("restOfEventPath", () => {
  it("podstrona i parametry po /e/{slug}", () => {
    expect(restOfEventPath("stary", "/e/stary/register?ref=mail")).toBe("/register?ref=mail");
    expect(restOfEventPath("stary", "/e/stary?utm=x")).toBe("?utm=x");
    expect(restOfEventPath("stary", "/e/stary")).toBe("");
  });

  it("nic spoza wydarzenia: inny adres, podobny prefiks, //, brak nagłówka", () => {
    expect(restOfEventPath("stary", "/e/inny/register")).toBe("");
    expect(restOfEventPath("stary", "/e/stary-2/register")).toBe("");
    expect(restOfEventPath("stary", "/e/stary//evil.example")).toBe("");
    expect(restOfEventPath("stary", null)).toBe("");
  });
});

describe("redirectIfEventRenamed", () => {
  const headers = (path?: string) => new Headers(path ? { [EVENT_PATH_HEADER]: path } : {});

  it("dawny adres → nowy, ta sama podstrona i parametry", async () => {
    route.status = { kind: "redirect", slug: "nowy" };
    await expect(redirectIfEventRenamed("stary", headers("/e/stary/register?ref=mail"), ORIGIN)).rejects.toThrow(
      "REDIRECT:/e/nowy/register?ref=mail",
    );
  });

  it("bez nagłówka ścieżki → strona główna nowego adresu", async () => {
    route.status = { kind: "redirect", slug: "nowy" };
    await expect(redirectIfEventRenamed("stary", headers(), ORIGIN)).rejects.toThrow("REDIRECT:/e/nowy");
  });

  it("brak przekierowania → wraca bez zmian (strona pokaże 404)", async () => {
    route.status = { kind: "ok" };
    await expect(redirectIfEventRenamed("stary", headers("/e/stary"), ORIGIN)).resolves.toBeUndefined();
  });
});
