// Sekcja „Własny układ” (typ bloki): kolumny z dowolnie ułożonymi blokami — nagłówek, tekst,
// przycisk, zdjęcie, film, odstęp. Treść w event_sections.content:
//   { heading?, layout, columns: Block[][], images: GaleriaImage[] }
// images to pula wgranych plików (te same akcje co galeria); blok „obraz” wskazuje plik z puli.
// Czysta logika, client-safe.

export type BlockKind = "znaczek" | "naglowek" | "tekst" | "przycisk" | "obraz" | "wideo" | "cytat" | "lista" | "mapa" | "odstep";
export type ColumnsLayout = "1" | "2" | "3" | "2-1" | "1-2";

export type BadgeBlock = { kind: "znaczek"; text: string };
export type HeadingBlock = { kind: "naglowek"; text: string; size?: "duzy" | "sredni" };
export type TextBlock = { kind: "tekst"; text: string };
export type ButtonBlock = { kind: "przycisk"; label: string; href: string; variant?: "glowny" | "obrys" };
export type ImageBlock = { kind: "obraz"; storage_path: string; alt?: string; href?: string };
export type VideoBlock = { kind: "wideo"; url: string };
export type SpacerBlock = { kind: "odstep"; size?: "maly" | "duzy" };
export type QuoteBlock = { kind: "cytat"; text: string; author?: string; role?: string };
/** Punkty listy w jednym tekście, po jednym w linii (płaska treść — limit zagnieżdżenia sekcji). */
export type ListBlock = { kind: "lista"; text: string; icon?: string };
export type MapBlock = { kind: "mapa"; address: string; label?: string };
export type Block = QuoteBlock | ListBlock | MapBlock | BadgeBlock | HeadingBlock | TextBlock | ButtonBlock | ImageBlock | VideoBlock | SpacerBlock;

export interface BlokiContent {
  heading?: string;
  layout: ColumnsLayout;
  columns: Block[][];
  images: { storage_path: string; alt?: string }[];
}

export const BLOCK_KINDS: BlockKind[] = ["znaczek", "naglowek", "tekst", "lista", "cytat", "przycisk", "obraz", "wideo", "mapa", "odstep"];

export const BLOCK_LABELS: Record<BlockKind, string> = {
  znaczek: "Znaczek",
  naglowek: "Nagłówek",
  tekst: "Tekst",
  przycisk: "Przycisk",
  obraz: "Zdjęcie",
  wideo: "Film",
  cytat: "Cytat",
  lista: "Lista z ikonami",
  mapa: "Mapa",
  odstep: "Odstęp",
};

export const LAYOUTS: ColumnsLayout[] = ["1", "2", "3", "2-1", "1-2"];

export const LAYOUT_LABELS: Record<ColumnsLayout, string> = {
  "1": "Jedna kolumna",
  "2": "Dwie równe kolumny",
  "3": "Trzy równe kolumny",
  "2-1": "Szeroka i wąska",
  "1-2": "Wąska i szeroka",
};

export const LAYOUT_COLUMNS: Record<ColumnsLayout, number> = { "1": 1, "2": 2, "3": 3, "2-1": 2, "1-2": 2 };

/** Punkty listy z ikonami: niepuste linie tekstu. */
export const LIST_MAX_ITEMS = 12;
export function listItems(text: string | undefined): string[] {
  return (text ?? "").split("\n").map((l) => l.trim()).filter(Boolean);
}

/** Linki do map dla bloku „Mapa” (bez klucza API; mapa ładuje się dopiero po kliknięciu). */
export function mapLinks(address: string): { embed: string; open: string } {
  const q = encodeURIComponent(address.trim());
  return {
    embed: `https://www.google.com/maps?q=${q}&output=embed`,
    open: `https://www.google.com/maps/search/?api=1&query=${q}`,
  };
}

/** Najwięcej bloków w całej sekcji i zdjęć w puli. */
export const MAX_BLOCKS = 30;
export const MAX_BLOCK_IMAGES = 12;

export function newBlock(kind: BlockKind): Block {
  switch (kind) {
    case "znaczek":
      return { kind, text: "" };
    case "naglowek":
      return { kind, text: "", size: "sredni" };
    case "tekst":
      return { kind, text: "" };
    case "przycisk":
      return { kind, label: "", href: "", variant: "glowny" };
    case "obraz":
      return { kind, storage_path: "", alt: "" };
    case "wideo":
      return { kind, url: "" };
    case "cytat":
      return { kind, text: "", author: "", role: "" };
    case "lista":
      return { kind, text: "", icon: "check" };
    case "mapa":
      return { kind, address: "", label: "" };
    case "odstep":
      return { kind, size: "maly" };
  }
}

export const isLayout = (v: unknown): v is ColumnsLayout => typeof v === "string" && (LAYOUTS as string[]).includes(v);

/**
 * Kolumny pod nowy układ: przy mniejszej liczbie kolumn bloki z usuniętych trafiają na koniec
 * ostatniej zostającej (nic nie ginie), przy większej dochodzą puste kolumny.
 */
export function reshapeColumns(columns: Block[][], layout: ColumnsLayout): Block[][] {
  const count = LAYOUT_COLUMNS[layout];
  const next = columns.slice(0, count).map((c) => [...c]);
  while (next.length < count) next.push([]);
  const overflow = columns.slice(count).flat();
  if (overflow.length) next[count - 1].push(...overflow);
  return next;
}

/** Pliki z puli, które wskazuje jakiś blok „obraz”. */
export function referencedImagePaths(columns: unknown): Set<string> {
  const paths = new Set<string>();
  if (!Array.isArray(columns)) return paths;
  for (const col of columns) {
    if (!Array.isArray(col)) continue;
    for (const b of col) {
      if (b && typeof b === "object" && (b as Block).kind === "obraz") {
        const p = (b as ImageBlock).storage_path;
        if (typeof p === "string" && p) paths.add(p);
      }
    }
  }
  return paths;
}

/** Treść z bazy (dowolny kształt) → kolumny zgodne z układem, tylko znane bloki. */
export function parseBlokiContent(raw: Record<string, unknown>): BlokiContent {
  const layout = isLayout(raw.layout) ? raw.layout : "1";
  const cols = Array.isArray(raw.columns) ? (raw.columns as unknown[]) : [];
  const columns = cols.map((c) =>
    Array.isArray(c)
      ? (c as unknown[]).filter(
          (b): b is Block => !!b && typeof b === "object" && (BLOCK_KINDS as string[]).includes((b as Block).kind),
        )
      : [],
  );
  const images = Array.isArray(raw.images) ? (raw.images as BlokiContent["images"]) : [];
  return {
    ...(typeof raw.heading === "string" && raw.heading ? { heading: raw.heading } : {}),
    layout,
    columns: reshapeColumns(columns, layout),
    images,
  };
}

/** Czy blok coś pokaże na stronie (pusty tekst, przycisk bez adresu itp. — pomijany). */
export function isBlockFilled(b: Block): boolean {
  switch (b.kind) {
    case "znaczek":
    case "naglowek":
    case "tekst":
      return !!b.text?.trim();
    case "przycisk":
      return !!b.label?.trim() && !!b.href?.trim();
    case "obraz":
      return !!b.storage_path;
    case "wideo":
      return !!b.url?.trim();
    case "cytat":
      return !!b.text?.trim();
    case "lista":
      return listItems(b.text).length > 0;
    case "mapa":
      return !!b.address?.trim();
    case "odstep":
      return true;
  }
}

/**
 * Walidacja treści sekcji „Własny układ”. isUrl — ta sama reguła linków co w innych sekcjach
 * (http/https albo ścieżka od /); videoOk — rozpoznany link YouTube/Vimeo.
 */
export function validateBlokiContent(
  c: Record<string, unknown>,
  isUrl: (u: string) => boolean,
  videoOk: (u: string) => boolean,
  isIcon: (icon: string) => boolean = () => true,
): string | null {
  if (!isLayout(c.layout)) return "Wybierz układ kolumn.";
  if (!Array.isArray(c.columns) || c.columns.length !== LAYOUT_COLUMNS[c.layout]) return "Nieprawidłowe kolumny.";
  const images = Array.isArray(c.images) ? (c.images as { storage_path?: unknown }[]) : [];
  if (images.length > MAX_BLOCK_IMAGES) return `Sekcja mieści najwyżej ${MAX_BLOCK_IMAGES} zdjęć.`;
  const pool = new Set(images.map((i) => i?.storage_path).filter((p): p is string => typeof p === "string"));

  let total = 0;
  for (const col of c.columns as unknown[]) {
    if (!Array.isArray(col)) return "Nieprawidłowe kolumny.";
    for (const raw of col as unknown[]) {
      total += 1;
      if (!raw || typeof raw !== "object") return "Nieprawidłowy blok.";
      const b = raw as Record<string, unknown>;
      switch (b.kind) {
        case "znaczek":
          if (typeof b.text !== "string" || !b.text.trim()) return "Znaczek nie może być pusty.";
          if (b.text.length > 50) return "Znaczek może mieć najwyżej 50 znaków.";
          break;
        case "naglowek":
          if (typeof b.text !== "string" || !b.text.trim()) return "Nagłówek nie może być pusty.";
          if (b.text.length > 200) return "Nagłówek może mieć najwyżej 200 znaków.";
          if (b.size !== undefined && b.size !== "duzy" && b.size !== "sredni") return "Nieprawidłowy rozmiar nagłówka.";
          break;
        case "tekst":
          if (typeof b.text !== "string" || !b.text.trim()) return "Blok tekstu nie może być pusty.";
          break;
        case "przycisk":
          if (typeof b.label !== "string" || !b.label.trim()) return "Przycisk musi mieć napis.";
          if (b.label.length > 60) return "Napis na przycisku może mieć najwyżej 60 znaków.";
          if (typeof b.href !== "string" || !isUrl(b.href)) return "Przycisk musi mieć poprawny adres (https://…, /ścieżka albo #kotwica).";
          if (b.variant !== undefined && b.variant !== "glowny" && b.variant !== "obrys") return "Nieprawidłowy wygląd przycisku.";
          break;
        case "obraz":
          if (typeof b.storage_path !== "string" || !b.storage_path) return "Wgraj zdjęcie albo usuń pusty blok zdjęcia.";
          if (!pool.has(b.storage_path)) return "Zdjęcie w bloku nie istnieje — wgraj je ponownie.";
          if (b.alt !== undefined && (typeof b.alt !== "string" || b.alt.length > 200)) return "Opis zdjęcia może mieć najwyżej 200 znaków.";
          if (b.href !== undefined && b.href !== "" && (typeof b.href !== "string" || !isUrl(b.href)))
            return "Link przy zdjęciu musi być poprawnym adresem (https://…, /ścieżka albo #kotwica).";
          break;
        case "wideo":
          if (typeof b.url !== "string" || !videoOk(b.url)) return "Wklej link do filmu z YouTube albo Vimeo.";
          break;
        case "cytat":
          if (typeof b.text !== "string" || !b.text.trim()) return "Cytat nie może być pusty.";
          if (b.text.length > 1000) return "Cytat może mieć najwyżej 1000 znaków.";
          for (const key of ["author", "role"] as const) {
            if (b[key] !== undefined && (typeof b[key] !== "string" || (b[key] as string).length > 120))
              return "Autor i rola przy cytacie mogą mieć najwyżej 120 znaków.";
          }
          break;
        case "lista": {
          if (typeof b.text !== "string") return "Nieprawidłowa lista.";
          const items = listItems(b.text);
          if (!items.length) return "Lista musi mieć co najmniej jeden punkt.";
          if (items.length > LIST_MAX_ITEMS) return `Lista może mieć najwyżej ${LIST_MAX_ITEMS} punktów.`;
          if (items.some((i) => i.length > 200)) return "Punkt listy może mieć najwyżej 200 znaków.";
          if (b.icon !== undefined && (typeof b.icon !== "string" || !isIcon(b.icon))) return "Nieprawidłowa ikona listy.";
          break;
        }
        case "mapa":
          if (typeof b.address !== "string" || !b.address.trim()) return "Mapa musi mieć adres.";
          if (b.address.length > 200) return "Adres może mieć najwyżej 200 znaków.";
          if (b.label !== undefined && (typeof b.label !== "string" || b.label.length > 120)) return "Nazwa miejsca może mieć najwyżej 120 znaków.";
          break;
        case "odstep":
          if (b.size !== undefined && b.size !== "maly" && b.size !== "duzy") return "Nieprawidłowy odstęp.";
          break;
        default:
          return "Nieznany rodzaj bloku.";
      }
    }
  }
  if (total === 0) return "Dodaj co najmniej jeden blok.";
  if (total > MAX_BLOCKS) return `Sekcja może mieć najwyżej ${MAX_BLOCKS} bloków.`;
  return null;
}

/** Kopia treści z podmienionymi ścieżkami zdjęć (kopiowanie edycji wydarzenia). */
export function remapBlockImages(columns: unknown, map: Map<string, string>): unknown {
  if (!Array.isArray(columns)) return columns;
  return columns.map((col) =>
    Array.isArray(col)
      ? col.map((b) =>
          b && typeof b === "object" && (b as Block).kind === "obraz" && map.has((b as ImageBlock).storage_path)
            ? { ...(b as ImageBlock), storage_path: map.get((b as ImageBlock).storage_path)! }
            : b,
        )
      : col,
  );
}
