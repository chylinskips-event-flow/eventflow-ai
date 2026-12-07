// Podgląd Brandingu na żywo: komunikaty między panelem (okno nadrzędne) a stroną wydarzenia
// w ramce (tryb podglądu organizatora). Tylko ta sama domena; treść sprawdzana po obu stronach.

export const BRAND_PREVIEW_UPDATE = "eventro:brand-preview";
export const BRAND_PREVIEW_READY = "eventro:brand-preview-ready";

export type BrandPreviewState = {
  /** Kolor akcentu #rrggbb albo null (kolory domyślne). */
  color: string | null;
  /** Adres logo (zapisane albo wybrany plik — blob: z tej samej domeny) albo null (bez logo). */
  logoUrl: string | null;
};

/** Adres obrazka dopuszczony w podglądzie: blob: z tej samej domeny albo http(s). */
export function isPreviewImageUrl(value: unknown, origin: string): value is string {
  if (typeof value !== "string" || value.length > 2000) return false;
  if (value.startsWith("blob:")) return value.startsWith(`blob:${origin}/`);
  try {
    const url = new URL(value);
    return url.protocol === "https:" || url.protocol === "http:";
  } catch {
    return false;
  }
}

/** Komunikat z panelu → stan podglądu albo null (obcy, uszkodzony). */
export function parseBrandPreviewMessage(data: unknown, origin: string): BrandPreviewState | null {
  if (!data || typeof data !== "object") return null;
  const d = data as Record<string, unknown>;
  if (d.type !== BRAND_PREVIEW_UPDATE) return null;
  const color = typeof d.color === "string" && /^#[0-9a-f]{6}$/i.test(d.color) ? d.color.toLowerCase() : null;
  const logoUrl = isPreviewImageUrl(d.logoUrl, origin) ? d.logoUrl : null;
  return { color, logoUrl };
}
