import { Fraunces } from "next/font/google";

/**
 * Krój szeryfowy stylu „Klasyczny” (Branding → Styl strony): strony wydarzenia i podgląd w panelu.
 * Bez preload: przeglądarka pobiera pliki dopiero, gdy strona ma styl „Klasyczny” (reguły CSS
 * odwołują się do --font-fraunces tylko pod [data-page-font="klasyczny"]).
 */
export const fraunces = Fraunces({
  preload: false,
  subsets: ["latin", "latin-ext"],
  variable: "--font-fraunces",
  display: "swap",
  style: ["normal", "italic"],
});
