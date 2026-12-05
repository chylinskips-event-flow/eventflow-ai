// Teksty Markdown w treści sekcji strony wydarzenia. Strona renderuje je na serwerze (renderMarkdown),
// a podgląd w panelu pobiera gotowy HTML akcją serwera — komponenty sekcji dostają funkcję md(tekst) → HTML.
// Czysta logika, client-safe.

export type MarkdownLookup = (text: string) => string;

/** Wszystkie teksty Markdown, które sekcja danego rodzaju pokaże na stronie. */
export function sectionMarkdownTexts(type: string, content: Record<string, unknown>): string[] {
  const str = (v: unknown) => (typeof v === "string" && v.trim() ? [v] : []);
  switch (type) {
    case "opis":
    case "tekst_zdjecie":
      return str(content.body);
    case "faq":
      return Array.isArray(content.items) ? content.items.flatMap((i) => str((i as { a?: unknown })?.a)) : [];
    case "bloki":
      return Array.isArray(content.columns)
        ? content.columns.flatMap((col) =>
            Array.isArray(col)
              ? col.flatMap((b) => ((b as { kind?: unknown })?.kind === "tekst" ? str((b as { text?: unknown }).text) : []))
              : [],
          )
        : [];
    default:
      return [];
  }
}

/** Mapa tekst → HTML jako funkcja dla komponentów (brak = pusty HTML). */
export const lookupFrom = (map: Record<string, string>): MarkdownLookup => (text) => map[text] ?? "";
