import { createAdminClient } from "@/lib/supabase/admin";
import { validateBlokiContent } from "@/lib/section-blocks";

export type SectionType =
  | "opis"
  | "faq"
  | "cta"
  | "dojazd"
  | "nocleg"
  | "galeria"
  | "highlights"
  | "tekst_zdjecie"
  | "wideo"
  | "odliczanie"
  | "liczby"
  | "opinie"
  | "logotypy"
  | "miejsca"
  | "bloki"
  | "fakty";

export const SECTION_TYPE_LABELS: Record<SectionType, string> = {
  opis: "Opis",
  faq: "FAQ",
  cta: "Wezwanie do działania",
  dojazd: "Dojazd",
  nocleg: "Noclegi",
  galeria: "Galeria",
  highlights: "Dlaczego warto",
  tekst_zdjecie: "Tekst ze zdjęciem",
  wideo: "Wideo",
  odliczanie: "Odliczanie",
  liczby: "Liczby",
  opinie: "Opinie",
  logotypy: "Logotypy",
  miejsca: "Miejsca",
  bloki: "Własny układ",
  fakty: "Najważniejsze informacje",
};

/** Krótki opis rodzaju sekcji w menu „Dodaj sekcję”. */
export const SECTION_TYPE_HINTS: Record<SectionType, string> = {
  opis: "Blok tekstu z nagłówkiem",
  faq: "Pytania i odpowiedzi",
  cta: "Nagłówek z przyciskiem",
  dojazd: "Adres i link do trasy",
  nocleg: "Polecane hotele",
  galeria: "Siatka zdjęć",
  highlights: "Punkty z ikonami",
  tekst_zdjecie: "Tekst obok zdjęcia, po lewej albo prawej",
  wideo: "Film z YouTube albo Vimeo",
  odliczanie: "Dni i godziny do startu wydarzenia",
  liczby: "Np. 300 uczestników, 20 prelegentów",
  opinie: "Cytaty z poprzednich edycji",
  logotypy: "Logo z podpisem i linkiem",
  miejsca: "Kilka adresów z linkami do mapy",
  bloki: "Kolumny z dowolnymi blokami: tekst, zdjęcia, przyciski, film",
  fakty: "Pasek: termin, miejsce, formuła, liczba miejsc",
};

export const ALL_SECTION_TYPES: SectionType[] = [
  "bloki",
  "fakty",
  "opis",
  "tekst_zdjecie",
  "highlights",
  "liczby",
  "wideo",
  "odliczanie",
  "opinie",
  "faq",
  "cta",
  "galeria",
  "logotypy",
  "dojazd",
  "miejsca",
  "nocleg",
];

/** Sekcje ze zdjęciami w content.images (pliki w buckecie event-sections pod {eventId}/{sectionId}/). */
export const IMAGE_SECTION_TYPES = ["galeria", "logotypy", "tekst_zdjecie", "bloki"] as const satisfies readonly SectionType[];
export type ImageSectionType = (typeof IMAGE_SECTION_TYPES)[number];
export function isImageSectionType(type: string): type is ImageSectionType {
  return (IMAGE_SECTION_TYPES as readonly string[]).includes(type);
}
/** Ile zdjęć mieści sekcja danego rodzaju (tekst ze zdjęciem: jedno, nowe zastępuje stare). */
export const IMAGE_LIMITS: Record<ImageSectionType, number> = { galeria: 60, logotypy: 40, tekst_zdjecie: 1, bloki: 12 };

export interface OpisContent {
  heading?: string;
  body: string;
}

export interface FaqItem {
  q: string;
  a: string;
}
export interface FaqContent {
  heading?: string;
  items: FaqItem[];
}

export interface CtaContent {
  heading: string;
  subtext?: string;
  button_label: string;
  button_href: string;
}

export interface DojazdContent {
  heading?: string;
  address: string;
  lat?: number;
  lng?: number;
  directions_url?: string;
}

export interface NoclegItem {
  name: string;
  url?: string;
  note?: string;
  distance?: string;
}
export interface NoclegContent {
  heading?: string;
  items: NoclegItem[];
}

export interface GaleriaImage {
  storage_path: string;
  alt?: string;
  /** Tylko logotypy: link po kliknięciu w logo. */
  url?: string;
}
export interface GaleriaContent {
  heading?: string;
  images: GaleriaImage[];
}

export type HighlightIcon =
  | "star"
  | "zap"
  | "target"
  | "globe"
  | "clock"
  | "users"
  | "award"
  | "check"
  | "lightbulb"
  | "shield"
  | "heart"
  | "trophy"
  | "rocket"
  | "thumbs-up";

export const HIGHLIGHT_ICONS: HighlightIcon[] = [
  "star",
  "zap",
  "target",
  "globe",
  "clock",
  "users",
  "award",
  "check",
  "lightbulb",
  "shield",
  "heart",
  "trophy",
  "rocket",
  "thumbs-up",
];

/** Polskie nazwy ikon do listy wyboru w panelu (wartość w bazie zostaje angielska). */
export const HIGHLIGHT_ICON_LABELS: Record<HighlightIcon, string> = {
  star: "Gwiazda",
  zap: "Błyskawica",
  target: "Cel",
  globe: "Globus",
  clock: "Zegar",
  users: "Ludzie",
  award: "Odznaka",
  check: "Ptaszek",
  lightbulb: "Żarówka",
  shield: "Tarcza",
  heart: "Serce",
  trophy: "Puchar",
  rocket: "Rakieta",
  "thumbs-up": "Kciuk w górę",
};

export interface HighlightItem {
  title: string;
  text?: string;
  icon?: HighlightIcon;
  /** Mała etykieta nad tytułem karty (np. „Wkrótce”, „Dla kobiet”). */
  badge?: string;
}
export interface HighlightsContent {
  heading?: string;
  items: HighlightItem[];
}

export interface TekstZdjecieContent {
  heading?: string;
  body: string;
  images: GaleriaImage[];
  image_side?: "left" | "right";
}
export interface WideoContent {
  heading?: string;
  url: string;
  caption?: string;
  /** Tytuł na okładce filmu (np. „Film z edycji 2026”); z nim film startuje dopiero po kliknięciu. */
  cover_title?: string;
  cover_subtitle?: string;
}
export interface OdliczanieContent {
  heading?: string;
  text?: string;
}
export interface LiczbaItem {
  value: string;
  label: string;
}
export interface LiczbyContent {
  heading?: string;
  items: LiczbaItem[];
}
export interface OpiniaItem {
  quote: string;
  author: string;
  role?: string;
}
export interface OpinieContent {
  heading?: string;
  items: OpiniaItem[];
}
export interface LogotypyContent {
  heading?: string;
  images: GaleriaImage[];
}
export interface MiejsceItem {
  name: string;
  address: string;
  note?: string;
  url?: string;
}
export interface FaktItem {
  label: string;
  value: string;
}
export interface FaktyContent {
  heading?: string;
  items: FaktItem[];
}
export const FAKTY_MAX = 6;

export interface MiejscaContent {
  heading?: string;
  items: MiejsceItem[];
}

/**
 * Bloki stałe strony (treść z innych zakładek panelu). Zapisane w event_sections jako wiersze
 * z pustą treścią — tylko po to, by stały w tej samej kolejności co sekcje. Patrz event-page-layout.
 */
export type BuiltinBlockType = "blok_opis" | "blok_prelegenci" | "blok_agenda" | "blok_partnerzy" | "blok_rejestracja";

export interface EventSection {
  id: string;
  event_id: string;
  type: SectionType | BuiltinBlockType;
  position: number;
  enabled: boolean;
  content: Record<string, unknown>;
  created_at: string;
  updated_at: string;
}

// ---- Content validation -----------------------------------------------

function isValidActionUrl(url: string): boolean {
  if (typeof url !== "string" || !url.trim()) return false;
  // Kotwica na tej samej stronie (#register, #agenda, #s-…).
  if (/^#[A-Za-z0-9_-]{1,64}$/.test(url)) return true;
  // Ścieżka na tej stronie. „/\\host” przeglądarka czyta jak „//host” (inna domena) — odrzucamy
  // odwrotny ukośnik, białe znaki i znaki sterujące.
  if (url.startsWith("/")) return !url.startsWith("//") && !/[\\\s\u0000-\u001f]/.test(url);
  try {
    const u = new URL(url);
    return u.protocol === "http:" || u.protocol === "https:";
  } catch {
    return false;
  }
}

/** Limity treści sekcji: rozmiar całości, długość tekstów, liczba elementów list. */
export const SECTION_LIMITS = { totalChars: 100_000, stringChars: 20_000, items: 60 } as const;

/** Pola tekstowe (na górze treści i w elementach list) — jeśli są, muszą być tekstem. */
const TEXT_KEYS = new Set([
  "heading", "body", "subtext", "button_label", "button_href", "address", "directions_url",
  "caption", "text", "url", "note", "distance", "name", "q", "a", "title", "icon", "value",
  "label", "quote", "author", "role", "alt", "storage_path", "image_side",
  "kind", "size", "variant", "href", "layout", "badge", "cover_title", "cover_subtitle",
]);

/** Kształt treści niezależnie od rodzaju sekcji: typy pól, długości, rozmiar. */
function validateContentShape(value: unknown, depth = 0): string | null {
  if (depth > 4) return "Treść sekcji jest zbyt zagnieżdżona.";
  if (Array.isArray(value)) {
    if (value.length > SECTION_LIMITS.items) return `Lista może mieć najwyżej ${SECTION_LIMITS.items} pozycji.`;
    for (const item of value) {
      const err = validateContentShape(item, depth + 1);
      if (err) return err;
    }
    return null;
  }
  if (typeof value === "string") {
    return value.length > SECTION_LIMITS.stringChars ? "Tekst jest za długi." : null;
  }
  if (value && typeof value === "object") {
    for (const [key, v] of Object.entries(value as Record<string, unknown>)) {
      if (TEXT_KEYS.has(key) && v !== undefined && v !== null && typeof v !== "string") return "Nieprawidłowa treść sekcji.";
      const err = validateContentShape(v, depth + 1);
      if (err) return err;
    }
  }
  return null;
}

export function validateSectionContent(
  type: SectionType,
  content: unknown,
): string | null {
  if (typeof content !== "object" || content === null)
    return "Treść sekcji musi być obiektem.";
  const c = content as Record<string, unknown>;
  if (JSON.stringify(c).length > SECTION_LIMITS.totalChars) return "Treść sekcji jest za duża.";
  const shapeError = validateContentShape(c);
  if (shapeError) return shapeError;

  switch (type) {
    case "opis": {
      if (typeof c.body !== "string" || !c.body.trim())
        return "Pole Tresc jest wymagane.";
      if (c.heading !== undefined && typeof c.heading !== "string")
        return "Nieprawidlowy naglowek.";
      return null;
    }
    case "faq": {
      if (!Array.isArray(c.items)) return "Lista pytań jest wymagana.";
      for (const item of c.items as unknown[]) {
        if (typeof item !== "object" || item === null) return "Nieprawidłowe pytanie.";
        const it = item as Record<string, unknown>;
        if (typeof it.q !== "string" || !it.q.trim())
          return "Każde pytanie musi mieć treść.";
        if (typeof it.a !== "string" || !it.a.trim())
          return "Każda odpowiedź musi mieć treść.";
      }
      return null;
    }
    case "cta": {
      if (typeof c.heading !== "string" || !c.heading.trim())
        return "Pole Naglowek jest wymagane.";
      if (typeof c.button_label !== "string" || !c.button_label.trim())
        return "Pole Etykieta przycisku jest wymagane.";
      if (typeof c.button_href !== "string" || !isValidActionUrl(c.button_href))
        return "Pole Adres URL przycisku musi byc poprawnym adresem (http/https lub /sciezka).";
      return null;
    }
    case "dojazd": {
      if (typeof c.address !== "string" || !c.address.trim())
        return "Pole Adres jest wymagane.";
      if (c.directions_url !== undefined && c.directions_url !== "") {
        if (!isValidActionUrl(c.directions_url as string))
          return "Link do trasy musi być poprawnym adresem (http/https).";
      }
      return null;
    }
    case "nocleg": {
      if (!Array.isArray(c.items)) return "Lista noclegów jest wymagana.";
      for (const item of c.items as unknown[]) {
        if (typeof item !== "object" || item === null) return "Nieprawidłowy element listy.";
        const it = item as Record<string, unknown>;
        if (typeof it.name !== "string" || !it.name.trim())
          return "Każdy nocleg musi mieć nazwę.";
        if (it.url && !isValidActionUrl(it.url as string))
          return "URL noclegu musi być poprawnym adresem.";
      }
      return null;
    }
    case "galeria": {
      if (!Array.isArray(c.images)) return "Lista zdjęć jest wymagana.";
      return null;
    }
    case "highlights": {
      if (!Array.isArray(c.items)) return "Lista punktów jest wymagana.";
      for (const item of c.items as unknown[]) {
        if (typeof item !== "object" || item === null) return "Nieprawidłowy element.";
        const it = item as Record<string, unknown>;
        if (typeof it.title !== "string" || !it.title.trim())
          return "Każdy punkt musi mieć tytuł.";
        if (typeof it.badge === "string" && it.badge.length > 40) return "Etykieta może mieć najwyżej 40 znaków.";
      }
      return null;
    }
    case "tekst_zdjecie": {
      if (typeof c.body !== "string" || !c.body.trim()) return "Pole Treść jest wymagane.";
      if (c.image_side !== undefined && c.image_side !== "left" && c.image_side !== "right")
        return "Nieprawidłowe położenie zdjęcia.";
      return null;
    }
    case "wideo": {
      if (typeof c.url !== "string" || !parseVideoUrl(c.url))
        return "Wklej link do filmu z YouTube albo Vimeo (np. https://www.youtube.com/watch?v=…).";
      if (typeof c.cover_title === "string" && c.cover_title.length > 80) return "Tytuł na filmie może mieć najwyżej 80 znaków.";
      if (typeof c.cover_subtitle === "string" && c.cover_subtitle.length > 120) return "Podpis na filmie może mieć najwyżej 120 znaków.";
      return null;
    }
    case "odliczanie":
      return null;
    case "liczby": {
      if (!Array.isArray(c.items) || c.items.length === 0) return "Dodaj co najmniej jedną liczbę.";
      if (c.items.length > 8) return "Maksymalnie 8 liczb.";
      for (const item of c.items as unknown[]) {
        const it = (item ?? {}) as Record<string, unknown>;
        if (typeof it.value !== "string" || !it.value.trim()) return "Każda pozycja musi mieć liczbę.";
        if (typeof it.label !== "string" || !it.label.trim()) return "Każda pozycja musi mieć podpis.";
      }
      return null;
    }
    case "opinie": {
      if (!Array.isArray(c.items) || c.items.length === 0) return "Dodaj co najmniej jedną opinię.";
      for (const item of c.items as unknown[]) {
        const it = (item ?? {}) as Record<string, unknown>;
        if (typeof it.quote !== "string" || !it.quote.trim()) return "Każda opinia musi mieć treść.";
        if (typeof it.author !== "string" || !it.author.trim()) return "Każda opinia musi mieć autora.";
      }
      return null;
    }
    case "logotypy": {
      if (!Array.isArray(c.images)) return "Lista logotypów jest wymagana.";
      for (const img of c.images as unknown[]) {
        const it = (img ?? {}) as Record<string, unknown>;
        if (it.url && !isValidActionUrl(it.url as string)) return "Link przy logo musi być poprawnym adresem (http/https).";
      }
      return null;
    }
    case "fakty": {
      if (!Array.isArray(c.items) || c.items.length === 0) return "Dodaj co najmniej jedną informację.";
      if (c.items.length > FAKTY_MAX) return `Maksymalnie ${FAKTY_MAX} informacji.`;
      for (const item of c.items as unknown[]) {
        const it = (item ?? {}) as Record<string, unknown>;
        if (typeof it.label !== "string" || !it.label.trim()) return "Każda informacja musi mieć podpis (np. Termin).";
        if (typeof it.value !== "string" || !it.value.trim()) return "Każda informacja musi mieć treść.";
        if (it.label.length > 40) return "Podpis może mieć najwyżej 40 znaków.";
        if (it.value.length > 120) return "Treść informacji może mieć najwyżej 120 znaków.";
      }
      return null;
    }
    case "bloki":
      return validateBlokiContent(c, isValidActionUrl, (u) => parseVideoUrl(u) !== null, (i) => (HIGHLIGHT_ICONS as string[]).includes(i));
    case "miejsca": {
      if (!Array.isArray(c.items) || c.items.length === 0) return "Dodaj co najmniej jedno miejsce.";
      for (const item of c.items as unknown[]) {
        const it = (item ?? {}) as Record<string, unknown>;
        if (typeof it.name !== "string" || !it.name.trim()) return "Każde miejsce musi mieć nazwę.";
        if (typeof it.address !== "string" || !it.address.trim()) return "Każde miejsce musi mieć adres.";
        if (it.url && !isValidActionUrl(it.url as string)) return "Link przy miejscu musi być poprawnym adresem (http/https).";
      }
      return null;
    }
  }
}

/**
 * Link do filmu → adres osadzenia. YouTube w trybie bez ciasteczek (youtube-nocookie),
 * Vimeo z dnt=1. Inne serwisy: null.
 */
export function parseVideoUrl(raw: string): { provider: "youtube" | "vimeo"; embedUrl: string; id: string } | null {
  let u: URL;
  try {
    u = new URL(raw.trim());
  } catch {
    return null;
  }
  if (u.protocol !== "https:" && u.protocol !== "http:") return null;
  const host = u.hostname.replace(/^www\./, "").replace(/^m\./, "");
  const yt = /^[A-Za-z0-9_-]{11}$/;
  let id: string | null = null;
  if (host === "youtu.be") id = u.pathname.slice(1).split("/")[0];
  else if (host === "youtube.com" || host === "youtube-nocookie.com") {
    if (u.pathname === "/watch") id = u.searchParams.get("v");
    else {
      const m = /^\/(embed|shorts|live)\/([^/]+)/.exec(u.pathname);
      id = m ? m[2] : null;
    }
  }
  if (id !== null) return yt.test(id) ? { provider: "youtube", embedUrl: `https://www.youtube-nocookie.com/embed/${id}`, id } : null;

  if (host === "vimeo.com" || host === "player.vimeo.com") {
    const m = /^\/(?:video\/)?(\d{5,12})(?:\/|$)/.exec(u.pathname);
    if (m) return { provider: "vimeo", embedUrl: `https://player.vimeo.com/video/${m[1]}?dnt=1`, id: m[1] };
  }
  return null;
}

// ---- Default content per type ------------------------------------------

export function defaultContent(type: SectionType): Record<string, unknown> {
  switch (type) {
    case "opis":
      return { heading: "", body: "" };
    case "faq":
      return { heading: "", items: [] };
    case "cta":
      return { heading: "", subtext: "", button_label: "Zarejestruj się", button_href: "" };
    case "dojazd":
      return { heading: "", address: "", directions_url: "" };
    case "nocleg":
      return { heading: "", items: [] };
    case "galeria":
      return { heading: "", images: [] };
    case "highlights":
      return { heading: "", items: [] };
    case "tekst_zdjecie":
      return { heading: "", body: "", images: [], image_side: "right" };
    case "wideo":
      return { heading: "", url: "", caption: "" };
    case "odliczanie":
      return { heading: "Do startu zostało", text: "" };
    case "liczby":
      return { heading: "", items: [] };
    case "opinie":
      return { heading: "", items: [] };
    case "logotypy":
      return { heading: "", images: [] };
    case "miejsca":
      return { heading: "", items: [] };
    case "bloki":
      return { heading: "", layout: "2", columns: [[], []], images: [] };
    case "fakty":
      return { heading: "", items: [] };
  }
}

// ---- Data access (service_role only) -----------------------------------

export async function getEventSections(eventId: string): Promise<EventSection[]> {
  const supabase = createAdminClient();
  const { data } = await supabase
    .from("event_sections")
    .select("*")
    .eq("event_id", eventId)
    .order("position", { ascending: true });
  return (data ?? []) as EventSection[];
}

export async function getEnabledEventSections(
  eventId: string,
): Promise<EventSection[]> {
  const supabase = createAdminClient();
  const { data } = await supabase
    .from("event_sections")
    .select("*")
    .eq("event_id", eventId)
    .eq("enabled", true)
    .order("position", { ascending: true });
  return (data ?? []) as EventSection[];
}
