// Wygląd sekcji dodatkowej strony wydarzenia: tło, szerokość, wyrównanie i pozycja w menu strony.
// Zapisany w event_sections.content.style (bez migracji). Czysta logika, client-safe.

export type SectionBackground = "brak" | "szare" | "kolor" | "ciemne" | "zdjecie";
export type SectionWidth = "normalna" | "szeroka";
export type SectionAlign = "lewo" | "srodek";

export type SectionStyle = {
  background: SectionBackground;
  /** Plik w buckecie event-sections ({eventId}/{sectionId}/bg-….webp); tylko dla tła „zdjecie”. */
  background_image?: string;
  width: SectionWidth;
  align: SectionAlign;
  /** Napis w menu strony; pusty = sekcji nie ma w menu. */
  menu_label?: string;
};

export const DEFAULT_SECTION_STYLE: SectionStyle = { background: "brak", width: "normalna", align: "lewo" };

export const BACKGROUND_LABELS: Record<SectionBackground, string> = {
  brak: "Bez tła",
  szare: "Szare",
  kolor: "Kolor wydarzenia (jasny)",
  ciemne: "Ciemne",
  zdjecie: "Zdjęcie",
};
export const WIDTH_LABELS: Record<SectionWidth, string> = { normalna: "Zwykła", szeroka: "Szeroka" };
export const ALIGN_LABELS: Record<SectionAlign, string> = { lewo: "Do lewej", srodek: "Do środka" };

export const MENU_LABEL_MAX = 30;

const BACKGROUND_PATH = /^[0-9a-f-]{36}\/[0-9a-f-]{36}\/[\w.-]+\.webp$/;

const BACKGROUNDS = Object.keys(BACKGROUND_LABELS) as SectionBackground[];
const WIDTHS = Object.keys(WIDTH_LABELS) as SectionWidth[];
const ALIGNS = Object.keys(ALIGN_LABELS) as SectionAlign[];

/** Styl z bazy (dowolny kształt) → poprawny obiekt z domyślnymi wartościami. */
export function parseSectionStyle(raw: unknown): SectionStyle {
  const s = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const pick = <T extends string>(value: unknown, allowed: T[], fallback: T): T =>
    typeof value === "string" && (allowed as string[]).includes(value) ? (value as T) : fallback;
  // Tylko ścieżka pliku zapisana przez serwer ({eventId}/{sectionId}/plik.webp) — wartość trafia do url(...) w stylu.
  const image =
    typeof s.background_image === "string" && BACKGROUND_PATH.test(s.background_image) ? s.background_image : undefined;
  let background = pick(s.background, BACKGROUNDS, "brak");
  if (background === "zdjecie" && !image) background = "ciemne";
  const label = typeof s.menu_label === "string" ? s.menu_label.trim().slice(0, MENU_LABEL_MAX) : "";
  return {
    background,
    ...(image ? { background_image: image } : {}),
    width: pick(s.width, WIDTHS, "normalna"),
    align: pick(s.align, ALIGNS, "lewo"),
    ...(label ? { menu_label: label } : {}),
  };
}

/** Walidacja stylu z formularza. Zwraca komunikat błędu albo null. */
export function validateSectionStyle(raw: unknown): string | null {
  if (!raw || typeof raw !== "object") return "Nieprawidłowy wygląd sekcji.";
  const s = raw as Record<string, unknown>;
  if (!BACKGROUNDS.includes(s.background as SectionBackground)) return "Wybierz tło sekcji.";
  if (!WIDTHS.includes(s.width as SectionWidth)) return "Wybierz szerokość sekcji.";
  if (!ALIGNS.includes(s.align as SectionAlign)) return "Wybierz wyrównanie sekcji.";
  if (s.menu_label !== undefined && typeof s.menu_label !== "string") return "Nieprawidłowy napis w menu.";
  if (typeof s.menu_label === "string" && s.menu_label.trim().length > MENU_LABEL_MAX)
    return `Napis w menu może mieć najwyżej ${MENU_LABEL_MAX} znaków.`;
  return null;
}

/** Kotwica sekcji w adresie strony (#s-…), stała dla danej sekcji. */
export const sectionAnchor = (sectionId: string) => `s-${sectionId.slice(0, 8)}`;

/** Ciemny motyw wewnątrz sekcji (jasny tekst): tło ciemne i zdjęcie z przyciemnieniem. */
export const isDarkBackground = (b: SectionBackground) => b === "ciemne" || b === "zdjecie";

/** Krótki opis wyglądu do listy w panelu; null = wszystko domyślne. */
export function describeSectionStyle(style: SectionStyle): string | null {
  const parts: string[] = [];
  if (style.background !== "brak") parts.push(`tło: ${BACKGROUND_LABELS[style.background].toLowerCase()}`);
  if (style.width !== "normalna") parts.push("szeroka");
  if (style.align !== "lewo") parts.push("do środka");
  if (style.menu_label) parts.push(`w menu: „${style.menu_label}”`);
  return parts.length ? parts.join(" · ") : null;
}

/** Wygląd bez zmian (poza ewentualną nazwą w menu) — blok renderuje się bez oprawy. */
export function isDefaultSectionStyle(style: SectionStyle): boolean {
  return style.background === "brak" && style.width === "normalna" && style.align === "lewo";
}
