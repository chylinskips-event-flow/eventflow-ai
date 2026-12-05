import { describe, expect, it } from "vitest";
import { normalizeOrder, resolvePageLayout, virtualKey, visibleLayout } from "../event-page-layout";
import { parseVideoUrl, validateSectionContent, type EventSection } from "../event-sections";
import { countdownParts } from "@/components/event-sections/section-odliczanie";

let n = 0;
const row = (type: string, position: number, enabled = true): EventSection =>
  ({
    id: `id-${type}-${++n}`,
    event_id: "ev",
    type,
    position,
    enabled,
    content: {},
    created_at: `2026-01-01T00:00:${String(n).padStart(2, "0")}Z`,
    updated_at: "",
  }) as EventSection;

const types = (rows: EventSection[]) => resolvePageLayout(rows).map((i) => i.type);

describe("resolvePageLayout", () => {
  it("bez wierszy bloków: dawny układ — cztery bloki, sekcje dodatkowe, rejestracja na końcu", () => {
    const faq = row("faq", 0);
    const cta = row("cta", 1);
    expect(types([cta, faq])).toEqual([
      "blok_opis",
      "blok_prelegenci",
      "blok_agenda",
      "blok_partnerzy",
      "faq",
      "cta",
      "blok_rejestracja",
    ]);
    const layout = resolvePageLayout([faq]);
    expect(layout[0]).toMatchObject({ kind: "builtin", key: virtualKey("blok_opis"), virtual: true, enabled: true });
  });

  it("zapisana kolejność: bloki i sekcje przemieszane, ukryte bloki zostają na liście, ale nie na stronie", () => {
    const rows = [
      row("blok_rejestracja", 1),
      row("wideo", 0),
      row("blok_agenda", 2),
      row("blok_opis", 3),
      row("blok_prelegenci", 4, false),
      row("blok_partnerzy", 5),
    ];
    expect(types(rows)).toEqual(["wideo", "blok_rejestracja", "blok_agenda", "blok_opis", "blok_prelegenci", "blok_partnerzy"]);
    expect(visibleLayout(rows).map((i) => i.type)).not.toContain("blok_prelegenci");
  });

  it("rejestracji nie da się ukryć, podwójny wiersz bloku liczy się raz", () => {
    const rows = [row("blok_rejestracja", 0, false), row("blok_agenda", 1), row("blok_agenda", 2)];
    const layout = resolvePageLayout(rows);
    expect(layout.find((i) => i.type === "blok_rejestracja")?.enabled).toBe(true);
    expect(layout.filter((i) => i.type === "blok_agenda")).toHaveLength(1);
  });
});

describe("normalizeOrder", () => {
  it("pomija obce i powtórzone klucze, brakujące dopisuje na końcu", () => {
    const faq = row("faq", 0);
    const layout = resolvePageLayout([faq]);
    const order = normalizeOrder(layout, [faq.id, "obcy", faq.id, virtualKey("blok_rejestracja")]);
    expect(order.slice(0, 2)).toEqual([faq.id, virtualKey("blok_rejestracja")]);
    expect(order).toHaveLength(layout.length);
    expect(new Set(order).size).toBe(order.length);
  });

  it("klucz tymczasowy bloku trafia w zapisany już wiersz (panel jeszcze nieodświeżony)", () => {
    const agenda = row("blok_agenda", 0);
    const faq = row("faq", 1);
    const layout = resolvePageLayout([agenda, faq]);
    const order = normalizeOrder(layout, [faq.id, virtualKey("blok_agenda")]);
    expect(order.slice(0, 2)).toEqual([faq.id, agenda.id]);
  });
});

describe("parseVideoUrl", () => {
  it.each([
    ["https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=10", "https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ"],
    ["https://youtu.be/dQw4w9WgXcQ?si=abc", "https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ"],
    ["https://m.youtube.com/shorts/dQw4w9WgXcQ", "https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ"],
    ["https://www.youtube.com/live/dQw4w9WgXcQ", "https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ"],
    ["https://vimeo.com/76979871", "https://player.vimeo.com/video/76979871?dnt=1"],
    ["https://player.vimeo.com/video/76979871", "https://player.vimeo.com/video/76979871?dnt=1"],
  ])("%s → osadzenie", (url, embed) => {
    expect(parseVideoUrl(url)?.embedUrl).toBe(embed);
  });

  it.each(["", "nie link", "https://example.com/watch?v=dQw4w9WgXcQ", "javascript:alert(1)", "https://www.youtube.com/watch?v=<script>"])(
    "odrzuca %s",
    (url) => {
      expect(parseVideoUrl(url)).toBeNull();
    },
  );
});

describe("walidacja nowych sekcji", () => {
  it("wideo wymaga linku z YouTube albo Vimeo", () => {
    expect(validateSectionContent("wideo", { url: "https://example.com" })).toMatch(/YouTube/);
    expect(validateSectionContent("wideo", { url: "https://youtu.be/dQw4w9WgXcQ" })).toBeNull();
  });

  it("liczby: wartość i podpis, najwyżej 8", () => {
    expect(validateSectionContent("liczby", { items: [] })).toBeTruthy();
    expect(validateSectionContent("liczby", { items: [{ value: "300", label: "" }] })).toMatch(/podpis/);
    expect(validateSectionContent("liczby", { items: Array(9).fill({ value: "1", label: "x" }) })).toMatch(/8/);
    expect(validateSectionContent("liczby", { items: [{ value: "300+", label: "uczestników" }] })).toBeNull();
  });

  it("opinie, miejsca, logotypy, tekst ze zdjęciem", () => {
    expect(validateSectionContent("opinie", { items: [{ quote: "Super", author: "" }] })).toMatch(/autora/);
    expect(validateSectionContent("miejsca", { items: [{ name: "EC1", address: "Targowa 1", url: "ftp://x" }] })).toMatch(/http/);
    expect(validateSectionContent("logotypy", { images: [{ storage_path: "a", url: "javascript:x" }] })).toMatch(/http/);
    expect(validateSectionContent("tekst_zdjecie", { body: "", images: [] })).toMatch(/Treść/);
    expect(validateSectionContent("tekst_zdjecie", { body: "Tekst", images: [], image_side: "top" })).toBeTruthy();
    expect(validateSectionContent("odliczanie", {})).toBeNull();
  });
});

describe("countdownParts", () => {
  it("dni, godziny i minuty do startu (minuty w górę); po starcie null", () => {
    const start = Date.UTC(2027, 0, 2, 10, 0);
    expect(countdownParts(start, Date.UTC(2027, 0, 1, 7, 30, 30))).toEqual({ days: 1, hours: 2, minutes: 30 });
    expect(countdownParts(start, start)).toBeNull();
  });
});

describe("limity treści sekcji (przegląd bezpieczeństwa)", () => {
  it("nagłówek nie-tekstowy, za długi tekst i za długa lista są odrzucane", () => {
    expect(validateSectionContent("faq", { heading: { x: 1 }, items: [] })).toBeTruthy();
    expect(validateSectionContent("opis", { body: "x".repeat(20_001) })).toMatch(/za długi/);
    expect(validateSectionContent("faq", { items: Array(61).fill({ q: "a", a: "b" }) })).toMatch(/60/);
    expect(validateSectionContent("faq", { heading: "FAQ", items: [{ q: "a", a: "b" }] })).toBeNull();
  });
});
