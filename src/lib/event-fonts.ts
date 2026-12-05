import { Fraunces } from "next/font/google";

/** Krój szeryfowy stylu „Klasyczny” (Branding → Styl strony): strony wydarzenia i podgląd w panelu. */
export const fraunces = Fraunces({
  subsets: ["latin", "latin-ext"],
  variable: "--font-fraunces",
  display: "swap",
  style: ["normal", "italic"],
});
