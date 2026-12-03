import sharp from "sharp";
import { MAX_INPUT_PIXELS } from "@/lib/gallery-core";
import { LOGO_BOX, type EmailLogo } from "@/lib/email/layout";

// Logo wydarzenia w nagłówku maila. Pobierane przy wysyłce z publicznego bucketu,
// zmniejszane i zapisywane jako PNG (Outlook nie wyświetla WebP), dołączane jako obraz
// inline (Content-ID) — jak kod QR: widać je bez wczytywania obrazów z zewnątrz.
// Każdy błąd (brak pliku, timeout, uszkodzony obraz) = mail bez logo, nigdy bez maila.

export const LOGO_CONTENT_ID = "event-logo";

export { LOGO_BOX };

const MAX_LOGO_BYTES = 5 * 1024 * 1024;
const FETCH_TIMEOUT_MS = 4000;
const PUBLIC_PATH = "/storage/v1/object/public/event-logos/";

export type EmailLogoAttachment = { filename: string; content: Buffer; contentId: string };
export type LoadedEmailLogo = { logo: EmailLogo; attachment: EmailLogoAttachment };

/** Tylko pliki z bucketu event-logos naszej instancji Supabase (bez pobierania dowolnych adresów). */
export function isEventLogoUrl(url: string, supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL): boolean {
  if (!supabaseUrl) return false;
  try {
    const u = new URL(url);
    return u.origin === new URL(supabaseUrl).origin && u.pathname.startsWith(PUBLIC_PATH);
  } catch {
    return false;
  }
}

/** Wymiary wyświetlania: proporcje obrazu wpisane w pole LOGO_BOX. */
export function fitLogoBox(width: number, height: number): { width: number; height: number } {
  const ratio = width / height;
  if (LOGO_BOX.height * ratio <= LOGO_BOX.width) {
    return { width: Math.max(1, Math.round(LOGO_BOX.height * ratio)), height: LOGO_BOX.height };
  }
  return { width: LOGO_BOX.width, height: Math.max(1, Math.round(LOGO_BOX.width / ratio)) };
}

/**
 * Czy logo jest jasne i przezroczyste (np. białe logo na przezroczystym tle) —
 * takie znika na białej plakietce, więc nagłówek pokazuje je na ciemnym tle.
 */
async function isLightTransparent(png: Buffer): Promise<boolean> {
  const { data, info } = await sharp(png).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  let opaque = 0;
  let transparent = 0;
  let lum = 0;
  for (let i = 0; i < data.length; i += info.channels) {
    if (data[i + 3] < 128) {
      transparent++;
      continue;
    }
    opaque++;
    lum += (0.2126 * data[i] + 0.7152 * data[i + 1] + 0.0722 * data[i + 2]) / 255;
  }
  if (!opaque || transparent / (opaque + transparent) < 0.05) return false;
  return lum / opaque > 0.8;
}

async function fetchAndPrepare(url: string, alt: string): Promise<LoadedEmailLogo | null> {
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) });
    if (!res.ok) return null;
    const input = Buffer.from(await res.arrayBuffer());
    if (input.length === 0 || input.length > MAX_LOGO_BYTES) return null;

    const { data, info } = await sharp(input, { limitInputPixels: MAX_INPUT_PIXELS })
      .rotate()
      .resize({ width: LOGO_BOX.width * 2, height: LOGO_BOX.height * 2, fit: "inside", withoutEnlargement: true })
      .png()
      .toBuffer({ resolveWithObject: true });

    const size = fitLogoBox(info.width, info.height);
    return {
      logo: { src: `cid:${LOGO_CONTENT_ID}`, ...size, alt, light: await isLightTransparent(data) },
      attachment: { filename: "logo.png", content: data, contentId: LOGO_CONTENT_ID },
    };
  } catch (error) {
    console.warn("[email] logo wydarzenia pominięte:", error instanceof Error ? error.message : "unknown");
    return null;
  }
}

// Import gości i potwierdzenia wysyłają wiele maili tego samego wydarzenia — logo
// pobieramy raz na proces. Nowe logo ma nowy adres pliku, więc wpis nie bywa nieaktualny.
const cache = new Map<string, Promise<LoadedEmailLogo | null>>();
const CACHE_LIMIT = 50;

/** Logo wydarzenia do maila albo null (brak logo, obcy adres, błąd pobrania). */
export async function loadEmailLogo(url: string | null | undefined, alt: string): Promise<LoadedEmailLogo | null> {
  if (!url || !isEventLogoUrl(url)) return null;
  let pending = cache.get(url);
  if (!pending) {
    if (cache.size >= CACHE_LIMIT) cache.delete(cache.keys().next().value!);
    pending = fetchAndPrepare(url, "");
    cache.set(url, pending);
    // Nieudane pobranie nie zostaje w pamięci — następny mail spróbuje ponownie.
    void pending.then((r) => {
      if (!r) cache.delete(url);
    });
  }
  const loaded = await pending;
  return loaded ? { ...loaded, logo: { ...loaded.logo, alt } } : null;
}

/** Załączniki maila z logo (pusta lista, gdy logo nie ma). */
export function logoAttachments(loaded: LoadedEmailLogo | null): EmailLogoAttachment[] {
  return loaded ? [loaded.attachment] : [];
}
