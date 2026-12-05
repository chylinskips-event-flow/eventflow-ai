import { describe, expect, it } from "vitest";
import {
  DEFAULT_SECTION_STYLE,
  describeSectionStyle,
  parseSectionStyle,
  sectionAnchor,
  validateSectionStyle,
} from "../event-section-style";

describe("parseSectionStyle", () => {
  it("brak albo śmieci → domyślny wygląd", () => {
    expect(parseSectionStyle(undefined)).toEqual(DEFAULT_SECTION_STYLE);
    expect(parseSectionStyle({ background: "neon", width: 5, align: "prawo" })).toEqual(DEFAULT_SECTION_STYLE);
  });

  it("zdjęcie bez pliku → ciemne tło; napis w menu przycięty", () => {
    expect(parseSectionStyle({ background: "zdjecie" }).background).toBe("ciemne");
    const s = parseSectionStyle({ background: "zdjecie", background_image: "11111111-1111-4111-8111-111111111111/22222222-2222-4222-8222-222222222222/bg-1.webp", menu_label: `  ${"x".repeat(40)} ` });
    expect(s.background).toBe("zdjecie");
    expect(s.menu_label).toHaveLength(30);
  });

  it("ścieżka tła tylko w formacie zapisu serwera (bez wstrzyknięć do url(...))", () => {
    expect(parseSectionStyle({ background: "zdjecie", background_image: 'x") ; background:url("//evil' }).background_image).toBeUndefined();
    expect(parseSectionStyle({ background: "zdjecie", background_image: "../etc/bg.webp" }).background_image).toBeUndefined();
  });

  it("pusty napis w menu = sekcji nie ma w menu", () => {
    expect(parseSectionStyle({ menu_label: "   " })).not.toHaveProperty("menu_label");
  });
});

describe("validateSectionStyle", () => {
  it("przyjmuje poprawny styl, odrzuca nieznane wartości i za długi napis", () => {
    expect(validateSectionStyle({ background: "szare", width: "szeroka", align: "srodek", menu_label: "Opinie" })).toBeNull();
    expect(validateSectionStyle({ background: "x", width: "normalna", align: "lewo" })).toMatch(/tło/);
    expect(validateSectionStyle({ background: "brak", width: "normalna", align: "lewo", menu_label: "x".repeat(31) })).toMatch(/30/);
    expect(validateSectionStyle(null)).toBeTruthy();
  });
});

describe("opis i kotwica", () => {
  it("opis tylko zmienionych ustawień; kotwica z początku id", () => {
    expect(describeSectionStyle(DEFAULT_SECTION_STYLE)).toBeNull();
    expect(describeSectionStyle({ background: "szare", width: "szeroka", align: "srodek", menu_label: "FAQ" })).toBe(
      "tło: szare · szeroka · do środka · w menu: „FAQ”",
    );
    expect(sectionAnchor("1a3c97b0-b626-4521")).toBe("s-1a3c97b0");
  });
});

describe("isDefaultSectionStyle", () => {
  it("sama nazwa w menu nie zmienia wyglądu bloku", async () => {
    const { isDefaultSectionStyle } = await import("../event-section-style");
    expect(isDefaultSectionStyle(parseSectionStyle({ menu_label: "Zapisy" }))).toBe(true);
    expect(isDefaultSectionStyle(parseSectionStyle({ background: "szare" }))).toBe(false);
    expect(isDefaultSectionStyle(parseSectionStyle({ width: "szeroka" }))).toBe(false);
  });
});
