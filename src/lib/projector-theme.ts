import type { CSSProperties } from "react";
import { normalizeEventColorInput } from "@/lib/event-theme";

const DEFAULT_ACCENT = "#6366f1";

/**
 * Akcent ekranów rzutnika (ciemne tło) z koloru wydarzenia. Kolor organizatora bywa ciemny,
 * więc tekst i obramowania są rozjaśniane bielą — czytelne z końca sali.
 *  --proj        kolor bazowy (paski, wypełnienia)
 *  --proj-text   jasny odcień do tekstu na ciemnym tle
 *  --proj-soft   delikatne tło wyróżnień
 */
export function projectorAccentStyle(primaryColor: string | null | undefined): CSSProperties {
  const base = normalizeEventColorInput(primaryColor) ?? DEFAULT_ACCENT;
  return {
    "--proj": base,
    "--proj-text": `color-mix(in oklab, ${base} 45%, white)`,
    "--proj-soft": `color-mix(in oklab, ${base} 22%, transparent)`,
  } as CSSProperties;
}
