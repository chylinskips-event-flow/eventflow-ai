import { colord, extend } from "colord";
import a11yPlugin from "colord/plugins/a11y";
import type { CSSProperties } from "react";

extend([a11yPlugin]);

export type EventColorVars = {
  "--primary": string;
  "--primary-foreground": string;
  "--accent": string;
  "--accent-foreground": string;
  "--border": string;
  "--ring": string;
};

function pickReadableText(bgColor: string) {
  const white = "#ffffff";
  const black = "#0a0a0a";
  return colord(bgColor).contrast(white) >= colord(bgColor).contrast(black)
    ? white
    : black;
}

/**
 * Jaśniejszy wariant bazowego koloru, do tła/hover. Cel jasności jest
 * adaptacyjny (capped), nie addytywny — addytywne lighten() clamps do
 * #ffffff dla już jasnych kolorów wejściowych, czyniąc accent identycznym
 * z białym tłem strony. Pętla dociąga w dół, jeśli wynik i tak jest
 * praktycznie niewidoczny na tle (sanity floor, nie wymóg WCAG tekstu —
 * accent to panel, nie tekst).
 */
function deriveAccent(baseHex: string, background = "#ffffff") {
  const { h, s, l } = colord(baseHex).toHsl();
  let targetL = Math.min(l + 25, 94);
  let candidate = colord({ h, s, l: targetL }).toHex();
  let attempts = 0;

  while (
    colord(candidate).contrast(background) < 1.5 &&
    attempts < 10 &&
    targetL > 50
  ) {
    targetL -= 5;
    candidate = colord({ h, s, l: targetL }).toHex();
    attempts++;
  }

  return candidate;
}

/**
 * Ciemniejszy wariant — do tekstu/obramowań NA accent (nie na base!).
 * Liczony względem accent, bo to jest tło, na którym faktycznie ma być
 * czytelny. Iteruje, aż rzeczywisty kontrast (colord.contrast(), WCAG)
 * osiągnie 4.5:1 — z twardym fallbackiem biały/czarny, jeśli nawet pełne
 * dociemnienie nie wystarczy.
 */
function deriveAccentForeground(accentHex: string) {
  const { h, s, l } = colord(accentHex).toHsl();
  let candidateL = Math.max(l - 35, 5);
  let candidate = colord({ h, s, l: candidateL }).toHex();
  let attempts = 0;

  while (colord(candidate).contrast(accentHex) < 4.5 && attempts < 8) {
    candidateL = Math.max(candidateL - 8, 0);
    candidate = colord({ h, s, l: candidateL }).toHex();
    attempts++;
  }

  return colord(candidate).contrast(accentHex) >= 4.5
    ? candidate
    : pickReadableText(accentHex);
}

/** Kolor marki Eventro (globals.css --primary). Zapisany w wydarzeniu = brak własnego motywu. */
export const BRAND_PRIMARY = "#5146e5";

/**
 * Kolory, które NIE są wyborem organizatora: #000000 to dawna wartość domyślna pola
 * type=color (zapisywała się przy każdym zapisie formularza), BRAND_PRIMARY to obecna.
 */
const NO_THEME_COLORS = new Set(["#000000", "#000", BRAND_PRIMARY]);

const HEX_COLOR = /^#[0-9a-f]{6}$/i;

/**
 * Normalizuje kolor z formularza do zapisu: poprawny #rrggbb (małe litery) albo null,
 * gdy pole puste lub równe kolorowi domyślnemu. `undefined` = wartość niepoprawna.
 */
export function normalizeEventColorInput(value: unknown): string | null | undefined {
  if (typeof value !== "string" || !value.trim()) return null;
  const hex = value.trim().toLowerCase();
  if (!HEX_COLOR.test(hex)) return undefined;
  return NO_THEME_COLORS.has(hex) ? null : hex;
}

/** Minimalny kontrast tekstu z białym tłem (WCAG AA dla zwykłego tekstu). */
export const MIN_TEXT_CONTRAST = 4.5;

/** Kontrast koloru z białym tłem strony (1–21), zaokrąglony do 0,1. */
export function contrastOnWhite(hex: string): number {
  return Math.round(colord(hex).contrast("#ffffff") * 10) / 10;
}

/**
 * Ten sam odcień, przyciemniany, aż tekst w tym kolorze będzie czytelny na białym tle.
 * Zwraca null, gdy kolor już jest czytelny albo jest niepoprawny.
 */
export function suggestReadableColor(hex: string): string | null {
  const value = typeof hex === "string" ? hex.trim().toLowerCase() : "";
  if (!HEX_COLOR.test(value) || colord(value).contrast("#ffffff") >= MIN_TEXT_CONTRAST) return null;
  const { h, s, l } = colord(value).toHsl();
  for (let lightness = l - 2; lightness >= 0; lightness -= 2) {
    const candidate = colord({ h, s, l: lightness }).toHex();
    if (colord(candidate).contrast("#ffffff") >= MIN_TEXT_CONTRAST) return candidate;
  }
  return "#000000";
}

/** Czy wydarzenie ma własny kolor akcentu (inny niż domyślny). */
export function hasCustomEventColor(primaryColor: string | null | undefined): boolean {
  return normalizeEventColorInput(primaryColor) != null;
}

/**
 * Styl z nadpisanymi tokenami koloru dla stron wydarzenia albo undefined (globalny branding).
 * Wartość z bazy przechodzi przez walidację #rrggbb, więc do inline style nie trafi nic poza hex.
 * Bez --border: obramowania zostają neutralne (ciemne obramowania z akcentu były zbyt ciężkie).
 */
export function getEventThemeStyle(
  primaryColor: string | null | undefined,
): CSSProperties | undefined {
  const hex = normalizeEventColorInput(primaryColor);
  if (!hex) return undefined;
  const vars = getEventColorVars(hex);
  return {
    "--primary": vars["--primary"],
    "--primary-foreground": vars["--primary-foreground"],
    "--accent": vars["--accent"],
    "--accent-foreground": vars["--accent-foreground"],
    "--ring": vars["--ring"],
  } as CSSProperties;
}

export function getEventColorVars(primaryColorHex: string): EventColorVars {
  const base = colord(primaryColorHex).toHex();
  const accent = deriveAccent(base);
  const accentForeground = deriveAccentForeground(accent);

  return {
    "--primary": base,
    "--primary-foreground": pickReadableText(base),
    "--accent": accent,
    "--accent-foreground": accentForeground,
    "--border": accentForeground,
    "--ring": base,
  };
}
