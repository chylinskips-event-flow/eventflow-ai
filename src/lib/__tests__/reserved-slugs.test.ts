import { readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { RESERVED_SLUGS, SLUG_PATTERN, eventPublicPath, isShortEventSlug, validateSlug } from "@/lib/slug";

// Krótki adres wydarzenia eventro.pl/{adres}: żadna strona Eventro ani plik z public/ nie może
// kolidować z adresem wydarzenia. Nowa ścieżka najwyższego poziomu bez wpisu w RESERVED_SLUGS
// nie przejdzie tego testu.

const ROOT = process.cwd();

/** Pierwsze segmenty adresów z src/app (z wejściem w grupy tras „(nazwa)”). */
function topLevelSegments(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    if (/^\(.+\)$/.test(entry.name)) out.push(...topLevelSegments(join(dir, entry.name)));
    else out.push(entry.name);
  }
  return out;
}

describe("zarezerwowane adresy", () => {
  it("każda ścieżka najwyższego poziomu aplikacji jest zarezerwowana", () => {
    const segments = topLevelSegments(join(ROOT, "src/app")).filter((s) => SLUG_PATTERN.test(s));
    expect(segments.length).toBeGreaterThan(10);
    expect(segments.filter((s) => !RESERVED_SLUGS.has(s))).toEqual([]);
  });

  it("każdy katalog i plik bez rozszerzenia z public/ jest zarezerwowany", () => {
    const names = readdirSync(join(ROOT, "public")).filter((n) => SLUG_PATTERN.test(n));
    expect(names.filter((n) => !RESERVED_SLUGS.has(n))).toEqual([]);
  });

  it("nowy adres nie może zająć nazwy zarezerwowanej", () => {
    expect(validateSlug("cennik")).toMatch(/zarezerwowany/);
    expect(validateSlug("blog")).toMatch(/zarezerwowany/);
    expect(validateSlug("sbca")).toBeNull();
  });

  it("krótka ścieżka dla zwykłego adresu, /e/ dla zarezerwowanego", () => {
    expect(isShortEventSlug("sbca")).toBe(true);
    expect(isShortEventSlug("admin")).toBe(false);
    expect(isShortEventSlug("_next")).toBe(false);
    expect(eventPublicPath("sbca")).toBe("/sbca");
    expect(eventPublicPath("kontakt")).toBe("/e/kontakt");
  });
});

describe("adres sprzed rozszerzenia listy", () => {
  it("niezmieniony zarezerwowany adres przechodzi przy zapisie, zmiana na zarezerwowany — nie", () => {
    expect(validateSlug("demo", "demo")).toBeNull();
    expect(validateSlug("demo", "inny")).toMatch(/zarezerwowany/);
  });
});
