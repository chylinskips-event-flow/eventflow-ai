import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";

// Obrazy organizatora w publicznych bucketach: zmniejszone do rozmiaru wyświetlania i z długim
// cache (ścieżka zawiera Date.now(), więc pod tym samym adresem nie pojawi się inna treść).

const DIR = join(process.cwd(), "src/app/(organizer)/admin/events/[eventId]");
const SITES: [string, string[]][] = [
  ["actions.ts", ["PUBLIC_IMAGE_SIZES.logo", "PUBLIC_IMAGE_SIZES.badgeBackground"]],
  ["content/actions.ts", ["PUBLIC_IMAGE_SIZES.content"]],
  ["partners/actions.ts", ["PUBLIC_IMAGE_SIZES.logo"]],
  ["speakers/actions.ts", ["PUBLIC_IMAGE_SIZES.speakerPhoto"]],
];

describe("upload obrazów organizatora", () => {
  it.each(SITES)("%s: rozmiar docelowy i cache roczny tylko dla unikalnych ścieżek", (file, presets) => {
    const src = readFileSync(join(DIR, file), "utf8");
    for (const preset of presets) expect(src).toContain(preset);
    expect(src).not.toMatch(/stripImageMetadata\((\w+)\)/);
    const uploads = [...src.matchAll(/\.upload\((\w+), clean\.body, \{([^}]*)\}\)/g)];
    expect(uploads.length).toBe(presets.length);
    for (const [, pathVar, opts] of uploads) {
      expect(opts).toContain("cacheControl: IMMUTABLE_CACHE_CONTROL");
      const decl = new RegExp("const " + pathVar + " = \x60[^\x60]*\\$\\{Date\\.now\\(\\)\\}[^\x60]*\x60").exec(src);
      expect(decl, file + ": ścieżka " + pathVar + " musi zawierać Date.now()").not.toBeNull();
    }
  });
});
