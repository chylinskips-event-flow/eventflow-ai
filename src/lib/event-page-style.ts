// Styl strony wydarzenia (Branding → Styl strony). Zapisany w events.page_style (jsonb).
// Każde pole ma wartość domyślną = dotychczasowy wygląd, więc puste {} niczego nie zmienia.
// Czysta logika, client-safe.

export type PageFont = "nowoczesny" | "elegancki" | "klasyczny";
export type PageButtons = "zaokraglone" | "pigulki";
export type PageCards = "obramowane" | "miekkie";
export type PageHero = "kolor" | "jasny";

export type PageStyle = {
  font: PageFont;
  buttons: PageButtons;
  cards: PageCards;
  hero: PageHero;
  /** Słowo (fragment) nazwy wydarzenia pokazany w nagłówku strony kursywą w kolorze wydarzenia. */
  hero_accent?: string;
  /** Znaczek nad nazwą wydarzenia, np. „Wyłącznie na zaproszenie”; pusty = typ wydarzenia. */
  hero_badge?: string;
};

export const DEFAULT_PAGE_STYLE: PageStyle = { font: "nowoczesny", buttons: "zaokraglone", cards: "obramowane", hero: "kolor" };

export const FONT_LABELS: Record<PageFont, string> = {
  nowoczesny: "Nowoczesny (pogrubione nagłówki)",
  elegancki: "Elegancki (lekkie, duże nagłówki)",
  klasyczny: "Klasyczny (nagłówki szeryfowe)",
};
export const BUTTON_LABELS: Record<PageButtons, string> = { zaokraglone: "Lekko zaokrąglone", pigulki: "Owalne (pigułki)" };
export const CARD_LABELS: Record<PageCards, string> = { obramowane: "Z obramowaniem", miekkie: "Miękki cień, bez obramowania" };
export const HERO_LABELS: Record<PageHero, string> = {
  kolor: "Na kolorze wydarzenia",
  jasny: "Jasny, baner obok tytułu",
};

export const HERO_ACCENT_MAX = 40;
export const HERO_BADGE_MAX = 50;

const pick = <T extends string>(value: unknown, labels: Record<T, string>, fallback: T): T =>
  typeof value === "string" && value in labels ? (value as T) : fallback;

/** Styl z bazy (dowolny kształt) → poprawny obiekt z domyślnymi wartościami. */
export function parsePageStyle(raw: unknown): PageStyle {
  const s = (raw && typeof raw === "object" && !Array.isArray(raw) ? raw : {}) as Record<string, unknown>;
  const accent = typeof s.hero_accent === "string" ? s.hero_accent.trim().slice(0, HERO_ACCENT_MAX) : "";
  const badge = typeof s.hero_badge === "string" ? s.hero_badge.trim().slice(0, HERO_BADGE_MAX) : "";
  return {
    font: pick(s.font, FONT_LABELS, "nowoczesny"),
    buttons: pick(s.buttons, BUTTON_LABELS, "zaokraglone"),
    cards: pick(s.cards, CARD_LABELS, "obramowane"),
    hero: pick(s.hero, HERO_LABELS, "kolor"),
    ...(accent ? { hero_accent: accent } : {}),
    ...(badge ? { hero_badge: badge } : {}),
  };
}

/** Walidacja stylu z formularza. Zwraca komunikat błędu albo null. */
export function validatePageStyle(raw: unknown): string | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return "Nieprawidłowy styl strony.";
  const s = raw as Record<string, unknown>;
  if (!(typeof s.font === "string" && s.font in FONT_LABELS)) return "Wybierz krój nagłówków.";
  if (!(typeof s.buttons === "string" && s.buttons in BUTTON_LABELS)) return "Wybierz kształt przycisków.";
  if (!(typeof s.cards === "string" && s.cards in CARD_LABELS)) return "Wybierz styl kart.";
  if (!(typeof s.hero === "string" && s.hero in HERO_LABELS)) return "Wybierz nagłówek strony.";
  for (const [key, max, label] of [
    ["hero_accent", HERO_ACCENT_MAX, "Wyróżnione słowo"],
    ["hero_badge", HERO_BADGE_MAX, "Znaczek nad nazwą"],
  ] as const) {
    const v = s[key];
    if (v === undefined || v === null) continue;
    if (typeof v !== "string") return `${label}: nieprawidłowa wartość.`;
    if (v.trim().length > max) return `${label} może mieć najwyżej ${max} znaków.`;
  }
  return null;
}

/** Atrybuty na opakowaniu stron wydarzenia — reguły w globals.css ([data-page-…]). */
export function pageStyleAttributes(style: PageStyle): Record<string, string> {
  return {
    "data-page-font": style.font,
    "data-page-buttons": style.buttons,
    "data-page-cards": style.cards,
  };
}

/**
 * Nazwa wydarzenia podzielona na części do wyróżnienia: pierwsze wystąpienie hero_accent
 * (bez rozróżniania wielkości liter) → accent: true. Brak dopasowania = cała nazwa bez wyróżnienia.
 */
export function splitAccent(text: string, accent: string | undefined): { text: string; accent: boolean }[] {
  if (!accent) return [{ text, accent: false }];
  const at = text.toLocaleLowerCase("pl").indexOf(accent.toLocaleLowerCase("pl"));
  if (at < 0) return [{ text, accent: false }];
  return [
    { text: text.slice(0, at), accent: false },
    { text: text.slice(at, at + accent.length), accent: true },
    { text: text.slice(at + accent.length), accent: false },
  ].filter((p) => p.text);
}

/**
 * Nagłówek z wyróżnieniem w gwiazdkach: „Zatrzymaj się. *Poczuj.*” → części z accent: true.
 * Niesparowana gwiazdka zostaje zwykłym tekstem.
 */
export function parseStarAccent(text: string): { text: string; accent: boolean }[] {
  const parts: { text: string; accent: boolean }[] = [];
  const re = /\*([^*\n]+)\*/g;
  let last = 0;
  for (let m = re.exec(text); m; m = re.exec(text)) {
    if (m.index > last) parts.push({ text: text.slice(last, m.index), accent: false });
    parts.push({ text: m[1], accent: true });
    last = m.index + m[0].length;
  }
  if (last < text.length) parts.push({ text: text.slice(last), accent: false });
  return parts.length ? parts : [{ text, accent: false }];
}

/** Tekst nagłówka bez gwiazdek (np. tytuł iframe, menu). */
export const stripStarAccent = (text: string) => parseStarAccent(text).map((p) => p.text).join("");
