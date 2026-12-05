import { describe, expect, it } from "vitest";
import { parsePageStyle, parseStarAccent, splitAccent, stripStarAccent, validatePageStyle } from "../event-page-style";
import { parseRegisterIntro, validateRegisterIntro } from "../register-intro";
import { parseSectionStyle, validateSectionStyle } from "../event-section-style";
import { validateSectionContent } from "../event-sections";

describe("styl strony", () => {
  it("puste/nieznane wartości → domyślny wygląd", () => {
    expect(parsePageStyle(null)).toEqual({ font: "nowoczesny", buttons: "zaokraglone", cards: "obramowane", hero: "kolor" });
    expect(parsePageStyle({ font: "comic", hero: "jasny", hero_accent: "  Day ", hero_badge: "" })).toEqual({
      font: "nowoczesny",
      buttons: "zaokraglone",
      cards: "obramowane",
      hero: "jasny",
      hero_accent: "Day",
    });
  });

  it("walidacja formularza", () => {
    const ok = { font: "elegancki", buttons: "pigulki", cards: "miekkie", hero: "jasny" };
    expect(validatePageStyle(ok)).toBeNull();
    expect(validatePageStyle({ ...ok, font: "x" })).toMatch(/krój/);
    expect(validatePageStyle({ ...ok, hero_badge: "x".repeat(51) })).toMatch(/50/);
    expect(validatePageStyle({ ...ok, hero_accent: 5 })).toBeTruthy();
  });

  it("wyróżnione słowo w nazwie (bez rozróżniania wielkości liter)", () => {
    expect(splitAccent("HR Mindfulness Day", "mindfulness")).toEqual([
      { text: "HR ", accent: false },
      { text: "Mindfulness", accent: true },
      { text: " Day", accent: false },
    ]);
    expect(splitAccent("HR Day", "Mindfulness")).toEqual([{ text: "HR Day", accent: false }]);
  });

  it("*gwiazdki* w nagłówkach", () => {
    expect(parseStarAccent("Zatrzymaj się. *Poczuj.*")).toEqual([
      { text: "Zatrzymaj się. ", accent: false },
      { text: "Poczuj.", accent: true },
    ]);
    expect(parseStarAccent("Cena 5*")).toEqual([{ text: "Cena 5*", accent: false }]);
    expect(stripStarAccent("Program *dnia*")).toBe("Program dnia");
  });
});

describe("nadtytuł i nagłówek w wyglądzie sekcji", () => {
  it("parsowanie i limity", () => {
    const base = { background: "brak", width: "normalna", align: "lewo" };
    expect(parseSectionStyle({ ...base, eyebrow: " O wydarzeniu ", title: "Program *dnia*" })).toMatchObject({ eyebrow: "O wydarzeniu", title: "Program *dnia*" });
    expect(validateSectionStyle({ ...base, eyebrow: "x".repeat(61) })).toMatch(/60/);
    expect(validateSectionStyle({ ...base, title: 1 })).toBeTruthy();
  });
});

describe("tekst obok rejestracji", () => {
  it("pusta treść = brak tekstu, limity długości", () => {
    expect(parseRegisterIntro({ heading: "Jak dołączyć", body: "  " })).toBeNull();
    expect(parseRegisterIntro({ heading: " Jak ", body: "1. Krok", form_title: "" })).toEqual({ heading: "Jak", body: "1. Krok" });
    expect(validateRegisterIntro({ body: "x".repeat(5001) })).toMatch(/5000/);
    expect(validateRegisterIntro({ body: 3 })).toBeTruthy();
  });
});

describe("nowe pola sekcji", () => {
  it("najważniejsze informacje", () => {
    expect(validateSectionContent("fakty", { items: [] })).toBeTruthy();
    expect(validateSectionContent("fakty", { items: [{ label: "Termin", value: "" }] })).toMatch(/treść/);
    expect(validateSectionContent("fakty", { items: Array(7).fill({ label: "a", value: "b" }) })).toMatch(/6/);
    expect(validateSectionContent("fakty", { items: [{ label: "Termin", value: "5 marca 2027" }] })).toBeNull();
  });

  it("etykieta karty i tytuł na filmie", () => {
    expect(validateSectionContent("highlights", { items: [{ title: "A", badge: "x".repeat(41) }] })).toMatch(/40/);
    expect(validateSectionContent("wideo", { url: "https://youtu.be/dQw4w9WgXcQ", cover_title: "x".repeat(81) })).toMatch(/80/);
    expect(validateSectionContent("wideo", { url: "https://youtu.be/dQw4w9WgXcQ", cover_title: "Film z edycji 2026" })).toBeNull();
    expect(validateSectionContent("bloki", { layout: "1", columns: [[{ kind: "znaczek", text: "Na zaproszenie" }]], images: [] })).toBeNull();
  });
});

describe("teksty Markdown sekcji (podgląd na żywo)", () => {
  it("zbiera teksty do zamiany na HTML według rodzaju sekcji", async () => {
    const { sectionMarkdownTexts, lookupFrom } = await import("../section-markdown");
    expect(sectionMarkdownTexts("opis", { body: "**A**" })).toEqual(["**A**"]);
    expect(sectionMarkdownTexts("opis", { body: "  " })).toEqual([]);
    expect(sectionMarkdownTexts("faq", { items: [{ q: "?", a: "x" }, { q: "?", a: "" }] })).toEqual(["x"]);
    expect(
      sectionMarkdownTexts("bloki", { columns: [[{ kind: "tekst", text: "t1" }, { kind: "naglowek", text: "h" }], [{ kind: "tekst", text: "t2" }]] }),
    ).toEqual(["t1", "t2"]);
    expect(sectionMarkdownTexts("liczby", { items: [] })).toEqual([]);
    expect(lookupFrom({ a: "<p>a</p>" })("b")).toBe("");
  });
});
