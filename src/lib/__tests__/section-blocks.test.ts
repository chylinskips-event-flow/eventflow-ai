import { describe, expect, it } from "vitest";
import { validateSectionContent } from "../event-sections";
import {
  MAX_BLOCKS,
  isBlockFilled,
  listItems,
  mapLinks,
  parseBlokiContent,
  referencedImagePaths,
  remapBlockImages,
  reshapeColumns,
  type Block,
} from "../section-blocks";

const text = (t: string): Block => ({ kind: "tekst", text: t });
const img = (p: string): Block => ({ kind: "obraz", storage_path: p });

describe("reshapeColumns", () => {
  it("mniej kolumn: bloki z usuniętych trafiają na koniec ostatniej", () => {
    const cols = [[text("a")], [text("b")], [text("c")]];
    expect(reshapeColumns(cols, "2")).toEqual([[text("a")], [text("b"), text("c")]]);
    expect(reshapeColumns(cols, "1")).toEqual([[text("a"), text("b"), text("c")]]);
  });

  it("więcej kolumn: dochodzą puste", () => {
    expect(reshapeColumns([[text("a")]], "3")).toEqual([[text("a")], [], []]);
    expect(reshapeColumns([[text("a")]], "1-2")).toHaveLength(2);
  });
});

describe("parseBlokiContent", () => {
  it("nieznany układ → jedna kolumna, nieznane bloki pominięte, kolumny dopasowane", () => {
    const parsed = parseBlokiContent({ layout: "7", columns: [[text("a"), { kind: "skrypt" }], [text("b")]] });
    expect(parsed.layout).toBe("1");
    expect(parsed.columns).toEqual([[text("a"), text("b")]]);
  });
});

describe("walidacja sekcji „Własny układ”", () => {
  const base = { layout: "2", columns: [[text("Opis")], [img("e/s/1.webp")]], images: [{ storage_path: "e/s/1.webp" }] };

  it("poprawna treść przechodzi", () => {
    expect(validateSectionContent("bloki", base)).toBeNull();
  });

  it("liczba kolumn musi pasować do układu", () => {
    expect(validateSectionContent("bloki", { ...base, layout: "3" })).toMatch(/kolumny/);
  });

  it("zdjęcie musi pochodzić z puli wgranych plików", () => {
    expect(validateSectionContent("bloki", { ...base, images: [] })).toMatch(/nie istnieje/);
  });

  it("przycisk: napis i bezpieczny adres", () => {
    const button = (href: string) => ({ layout: "1", columns: [[{ kind: "przycisk", label: "Kup", href }]], images: [] });
    expect(validateSectionContent("bloki", button("javascript:alert(1)"))).toMatch(/adres/);
    expect(validateSectionContent("bloki", button("/register"))).toBeNull();
    expect(validateSectionContent("bloki", button("https://example.com"))).toBeNull();
    expect(validateSectionContent("bloki", button("#register"))).toBeNull();
    expect(validateSectionContent("bloki", button("//evil.example"))).toMatch(/adres/);
    expect(validateSectionContent("bloki", button("#<x>"))).toMatch(/adres/);
    // „/\\host” przeglądarka traktuje jak „//host” — inna domena.
    expect(validateSectionContent("bloki", button("/\\evil.example"))).toMatch(/adres/);
    expect(validateSectionContent("bloki", button("/rejestracja dla wszystkich"))).toMatch(/adres/);
    expect(validateSectionContent("bloki", button("/e/konferencja/register"))).toBeNull();
  });

  it("film tylko z YouTube/Vimeo, nieznany blok odrzucony, pusta sekcja odrzucona", () => {
    expect(validateSectionContent("bloki", { layout: "1", columns: [[{ kind: "wideo", url: "https://example.com/x" }]], images: [] })).toMatch(/YouTube/);
    expect(validateSectionContent("bloki", { layout: "1", columns: [[{ kind: "html", text: "<b>" }]], images: [] })).toMatch(/Nieznany/);
    expect(validateSectionContent("bloki", { layout: "1", columns: [[]], images: [] })).toMatch(/co najmniej/);
  });

  it("limit bloków", () => {
    const many = Array.from({ length: MAX_BLOCKS + 1 }, () => ({ kind: "odstep" }));
    expect(validateSectionContent("bloki", { layout: "1", columns: [many], images: [] })).toMatch(String(MAX_BLOCKS));
  });

  it("pola bloków muszą być tekstem", () => {
    expect(validateSectionContent("bloki", { layout: "1", columns: [[{ kind: "tekst", text: { a: 1 } }]], images: [] })).toBeTruthy();
  });
});

describe("zdjęcia w blokach", () => {
  it("referencedImagePaths i remapBlockImages", () => {
    const cols = [[img("a/1.webp"), text("x")], [img("a/2.webp")]];
    expect([...referencedImagePaths(cols)]).toEqual(["a/1.webp", "a/2.webp"]);
    const remapped = remapBlockImages(cols, new Map([["a/1.webp", "b/1.webp"]])) as Block[][];
    expect(remapped[0][0]).toEqual(img("b/1.webp"));
    expect(remapped[1][0]).toEqual(img("a/2.webp"));
  });

  it("isBlockFilled: puste bloki nie pokazują się", () => {
    expect(isBlockFilled(text("  "))).toBe(false);
    expect(isBlockFilled({ kind: "przycisk", label: "Kup", href: "" })).toBe(false);
    expect(isBlockFilled({ kind: "odstep" })).toBe(true);
  });
});

describe("nowe bloki: cytat, lista z ikonami, mapa", () => {
  const one = (block: Record<string, unknown>) => ({ layout: "1", columns: [[block]], images: [] });

  it("cytat: treść wymagana, autor i rola krótkie", () => {
    expect(validateSectionContent("bloki", one({ kind: "cytat", text: "Świetny dzień", author: "Anna", role: "HR" }))).toBeNull();
    expect(validateSectionContent("bloki", one({ kind: "cytat", text: " " }))).toMatch(/Cytat/);
    expect(validateSectionContent("bloki", one({ kind: "cytat", text: "x", author: "a".repeat(121) }))).toMatch(/120/);
  });

  it("lista: punkty w liniach, limit i znana ikona", () => {
    expect(listItems("  A\n\nB \n")).toEqual(["A", "B"]);
    expect(validateSectionContent("bloki", one({ kind: "lista", text: "A\nB", icon: "star" }))).toBeNull();
    expect(validateSectionContent("bloki", one({ kind: "lista", text: "\n \n" }))).toMatch(/co najmniej/);
    expect(validateSectionContent("bloki", one({ kind: "lista", text: Array(13).fill("x").join("\n") }))).toMatch(/12/);
    expect(validateSectionContent("bloki", one({ kind: "lista", text: "A", icon: "bomba" }))).toMatch(/ikona/);
  });

  it("mapa: adres wymagany, linki zakodowane", () => {
    expect(validateSectionContent("bloki", one({ kind: "mapa", address: "Targowa 1, Łódź", label: "EC1" }))).toBeNull();
    expect(validateSectionContent("bloki", one({ kind: "mapa", address: "" }))).toMatch(/adres/);
    expect(mapLinks("Targowa 1, Łódź").embed).toBe("https://www.google.com/maps?q=Targowa%201%2C%20%C5%81%C3%B3d%C5%BA&output=embed");
    expect(isBlockFilled({ kind: "mapa", address: "  " })).toBe(false);
  });
});
