import { describe, expect, it } from "vitest";
import {
  EMAIL_PLATFORM_FOOTER_END,
  EMAIL_PLATFORM_FOOTER_START,
  fromWithDisplayName,
  isPlatformBrandingHidden,
  pageTitle,
  stripPlatformFooter,
} from "@/lib/platform-branding-core";
import { renderEmail } from "@/lib/email/layout";

describe("isPlatformBrandingHidden", () => {
  it("wymaga ustawienia organizacji ORAZ funkcji w pakiecie", () => {
    expect(isPlatformBrandingHidden(true, true)).toBe(true);
    expect(isPlatformBrandingHidden(true, false)).toBe(false);
    expect(isPlatformBrandingHidden(false, true)).toBe(false);
    expect(isPlatformBrandingHidden(null, true)).toBe(false);
  });
});

describe("stopka maila", () => {
  it("renderEmail oznacza stopkę platformy, a stripPlatformFooter ją wycina", () => {
    const html = renderEmail({ title: "Konferencja", heading: null, contentHtml: "<p>Treść</p>" });
    expect(html).toContain(EMAIL_PLATFORM_FOOTER_START);
    expect(html).toContain("Eventro · eventro.pl");
    const stripped = stripPlatformFooter(html);
    expect(stripped).not.toContain("Eventro");
    expect(stripped).not.toContain("platformę wydarzeń");
    expect(stripped).toContain("<p>Treść</p>");
    expect(stripped).toContain("</html>");
  });

  it("bez znaczników — bez zmian", () => {
    expect(stripPlatformFooter("<p>x</p>")).toBe("<p>x</p>");
    expect(stripPlatformFooter(`${EMAIL_PLATFORM_FOOTER_END}a${EMAIL_PLATFORM_FOOTER_START}`)).toBe(
      `${EMAIL_PLATFORM_FOOTER_END}a${EMAIL_PLATFORM_FOOTER_START}`,
    );
  });
});

describe("fromWithDisplayName", () => {
  it("podmienia nazwę nadawcy, zostawia adres", () => {
    expect(fromWithDisplayName("Eventro <no-reply@eventro.pl>", "Konferencja Bałtyk 2027")).toBe(
      '"Konferencja Bałtyk 2027" <no-reply@eventro.pl>',
    );
    expect(fromWithDisplayName("no-reply@eventro.pl", "Gala")).toBe('"Gala" <no-reply@eventro.pl>');
  });

  it("usuwa znaki psujące nagłówek; pusta nazwa → bez zmian", () => {
    expect(fromWithDisplayName("Eventro <a@b.pl>", 'Zła "nazwa" <x>\r\nBcc: y')).toBe('"Zła nazwa xBcc: y" <a@b.pl>');
    expect(fromWithDisplayName("Eventro <a@b.pl>", '  "" ')).toBe("Eventro <a@b.pl>");
  });
});

describe("pageTitle", () => {
  it("white-label → tytuł absolutny (bez szablonu „· Eventro”)", () => {
    expect(pageTitle("Gala", true)).toEqual({ absolute: "Gala" });
    expect(pageTitle("Gala", false)).toBe("Gala");
  });
});
