// Statystyki strony wydarzenia — czysta logika (testowana jednostkowo): źródło wejścia,
// urządzenie, rodzaj podstrony, filtr robotów i dzienny skrót odwiedzającego.
import { createHash } from "node:crypto";

export type VisitKind = "view" | "registration";
export type Device = "mobile" | "tablet" | "desktop";

const BOT = /bot|crawl|spider|slurp|preview|facebookexternalhit|embedly|headless|lighthouse|pingdom|uptime|monitor|curl|wget|python-requests|axios|node-fetch/i;

export function isBot(userAgent: string | null | undefined): boolean {
  return !userAgent || BOT.test(userAgent);
}

export function deviceFrom(userAgent: string | null | undefined): Device {
  const ua = userAgent ?? "";
  if (/iPad|Tablet|Nexus (7|9|10)|SM-T/i.test(ua) || (/Android/i.test(ua) && !/Mobile/i.test(ua))) return "tablet";
  if (/Mobi|iPhone|Android/i.test(ua)) return "mobile";
  return "desktop";
}

const KNOWN_SOURCES: [RegExp, string][] = [
  [/(^|\.)google\./, "google"],
  [/(^|\.)bing\.com$/, "bing"],
  [/(^|\.)duckduckgo\.com$/, "duckduckgo"],
  [/(^|\.)(facebook\.com|fb\.com|fb\.me|messenger\.com)$/, "facebook"],
  [/(^|\.)instagram\.com$/, "instagram"],
  [/(^|\.)(linkedin\.com|lnkd\.in)$/, "linkedin"],
  [/(^|\.)(t\.co|twitter\.com|x\.com)$/, "x"],
  [/(^|\.)(youtube\.com|youtu\.be)$/, "youtube"],
  [/(^|\.)tiktok\.com$/, "tiktok"],
  [/(^|\.)wykop\.pl$/, "wykop"],
  [/(^|\.)(mail\.google\.com|outlook\.(live|office)\.com|poczta\.(onet|wp|interia)\.pl)$/, "email"],
];

function clean(value: unknown, max = 100): string | null {
  if (typeof value !== "string") return null;
  const v = value.trim().toLowerCase().replace(/[\u0000-\u001f]/g, "").slice(0, max);
  return v || null;
}

/**
 * Źródło wejścia: parametry UTM, a bez nich strona polecająca (znane serwisy pod wspólną nazwą,
 * reszta po domenie). Wejście z tej samej witryny albo bez strony polecającej = „direct”.
 */
export function visitSource(params: {
  utmSource?: unknown;
  utmMedium?: unknown;
  utmCampaign?: unknown;
  referrer?: unknown;
  host?: string | null;
}): { source: string; medium: string | null; campaign: string | null } {
  const medium = clean(params.utmMedium);
  const campaign = clean(params.utmCampaign);
  const utm = clean(params.utmSource);
  if (utm) return { source: utm, medium, campaign };

  let refHost: string | null = null;
  if (typeof params.referrer === "string" && params.referrer) {
    try {
      refHost = new URL(params.referrer).hostname.toLowerCase().replace(/^www\./, "");
    } catch {
      refHost = null;
    }
  }
  const ownHost = (params.host ?? "").toLowerCase().replace(/^www\./, "").split(":")[0];
  if (!refHost || refHost === ownHost) return { source: "direct", medium, campaign };
  const known = KNOWN_SOURCES.find(([re]) => re.test(refHost!));
  return { source: known ? known[1] : refHost.slice(0, 100), medium, campaign };
}

const PAGES: Record<string, string> = {
  "": "home",
  agenda: "agenda",
  speakers: "speakers",
  partners: "partners",
  register: "register",
  checkout: "checkout",
  welcome: "welcome",
  zdjecia: "gallery",
};

/** Podstrona z ścieżki: z prefiksem /e/{slug}, krótkim /{slug} albo bez (subdomena, własna domena). */
export function pageFromPath(pathname: unknown, slug: string): string | null {
  if (typeof pathname !== "string" || pathname.length > 300) return null;
  let rest = pathname.split("?")[0];
  for (const prefix of [`/e/${slug}`, `/${slug}`]) {
    if (rest === prefix || rest.startsWith(`${prefix}/`)) {
      rest = rest.slice(prefix.length);
      break;
    }
  }
  const first = rest.replace(/^\/+/, "").split("/")[0] ?? "";
  return PAGES[first] ?? null;
}

/** Strony liczone w statystykach (strona publiczna, rejestracja i zakup). Panel uczestnika — nie. */
export const TRACKED_PAGES = new Set(Object.values(PAGES));

/**
 * Dzienny skrót odwiedzającego: bez adresu IP i przeglądarki w bazie, nowy każdego dnia
 * (nie da się powiązać wizyt z różnych dni).
 */
export function visitorHash(params: { salt: string; day: string; eventId: string; ip: string; userAgent: string }): string {
  return createHash("sha256")
    .update(`${params.salt}|${params.day}|${params.eventId}|${params.ip}|${params.userAgent}`)
    .digest("hex")
    .slice(0, 16);
}

/** Nazwa źródła do wyświetlenia w panelu. */
export function sourceLabel(source: string): string {
  const labels: Record<string, string> = {
    direct: "Wejścia bezpośrednie",
    google: "Google",
    bing: "Bing",
    duckduckgo: "DuckDuckGo",
    facebook: "Facebook",
    instagram: "Instagram",
    linkedin: "LinkedIn",
    x: "X (Twitter)",
    youtube: "YouTube",
    tiktok: "TikTok",
    wykop: "Wykop",
    email: "Poczta e-mail",
    newsletter: "Newsletter",
  };
  return labels[source] ?? source;
}

export const PAGE_LABELS: Record<string, string> = {
  home: "Strona główna",
  agenda: "Agenda",
  speakers: "Prelegenci",
  partners: "Partnerzy",
  register: "Formularz rejestracji",
  checkout: "Zakup biletu",
  welcome: "Potwierdzenie rejestracji",
  gallery: "Galeria",
};

export const DEVICE_LABELS: Record<Device, string> = { mobile: "Telefon", tablet: "Tablet", desktop: "Komputer" };

// ─── Zestawienie dla panelu ──────────────────────────────────────────────────

export type DailyPoint = { day: string; views: number; visitors: number; registrations: number };
export type VisitStats = {
  views: number;
  visitors: number;
  registrations: number;
  daily: DailyPoint[];
  sources: { source: string; visitors: number; registrations: number }[];
  campaigns: { campaign: string; source: string; visitors: number }[];
  pages: { page: string; views: number }[];
  devices: { device: Device; visitors: number }[];
};

export const STATS_RANGES = [
  { key: "7", label: "7 dni", days: 7 },
  { key: "30", label: "30 dni", days: 30 },
  { key: "90", label: "90 dni", days: 90 },
] as const;
export type StatsRangeKey = (typeof STATS_RANGES)[number]["key"];

/**
 * Ile dni trzymamy surowe odsłony (event_page_visits). Panel czyta najwyżej najdłuższy zakres
 * STATS_RANGES; 10 dni zapasu na strefy czasowe i opóźnienie crona. Nowy, dłuższy zakres
 * automatycznie podnosi retencję (pilnuje tego test w page-visits-purge.test.ts).
 */
export const VISIT_RETENTION_DAYS = Math.max(...STATS_RANGES.map((r) => r.days)) + 10;

export function parseRange(raw: unknown): (typeof STATS_RANGES)[number] {
  return STATS_RANGES.find((r) => r.key === raw) ?? STATS_RANGES[1];
}

const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : Number(v) || 0);
const arr = (v: unknown): Record<string, unknown>[] => (Array.isArray(v) ? (v as Record<string, unknown>[]) : []);

/** Wynik funkcji event_visit_stats → typowane zestawienie (odporne na brakujące pola). */
export function parseVisitStats(raw: unknown): VisitStats {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  return {
    views: num(r.views),
    visitors: num(r.visitors),
    registrations: num(r.registrations),
    daily: arr(r.daily).map((d) => ({
      day: String(d.day),
      views: num(d.views),
      visitors: num(d.visitors),
      registrations: num(d.registrations),
    })),
    sources: arr(r.sources).map((s) => ({ source: String(s.source), visitors: num(s.visitors), registrations: num(s.registrations) })),
    campaigns: arr(r.campaigns).map((c) => ({ campaign: String(c.campaign), source: String(c.source), visitors: num(c.visitors) })),
    pages: arr(r.pages).map((p) => ({ page: String(p.page), views: num(p.views) })),
    devices: arr(r.devices)
      .filter((d) => d.device === "mobile" || d.device === "tablet" || d.device === "desktop")
      .map((d) => ({ device: d.device as Device, visitors: num(d.visitors) })),
  };
}

/** Dni bez odwiedzin jako zera — ciągła oś czasu wykresu (YYYY-MM-DD, kolejne dni kalendarza). */
export function fillDays(daily: DailyPoint[], fromDay: string, toDay: string): DailyPoint[] {
  const byDay = new Map(daily.map((d) => [d.day, d]));
  const out: DailyPoint[] = [];
  const cur = new Date(`${fromDay}T12:00:00Z`);
  const end = new Date(`${toDay}T12:00:00Z`);
  for (let i = 0; cur <= end && i < 400; i++) {
    const key = cur.toISOString().slice(0, 10);
    out.push(byDay.get(key) ?? { day: key, views: 0, visitors: 0, registrations: 0 });
    cur.setUTCDate(cur.getUTCDate() + 1);
  }
  return out;
}

/** Konwersja odwiedzin na rejestracje w procentach (jedno miejsce po przecinku). */
export function conversionRate(registrations: number, visitors: number): number | null {
  if (visitors <= 0) return null;
  return Math.round((registrations / visitors) * 1000) / 10;
}
