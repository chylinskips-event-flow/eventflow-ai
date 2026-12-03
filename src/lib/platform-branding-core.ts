// White-label — czysta logika (bez I/O). Odczyt z bazy: src/lib/platform-branding.ts.

/** Oznaczenia Eventro są ukryte, gdy organizacja to włączyła ORAZ pakiet ma funkcję white_label. */
export function isPlatformBrandingHidden(setting: boolean | null | undefined, featureEnabled: boolean): boolean {
  return setting === true && featureEnabled;
}

/** Znaczniki stopki maila z nazwą platformy — wycinane przy white-label (sendAppEmail). */
export const EMAIL_PLATFORM_FOOTER_START = "<!--platform-footer-->";
export const EMAIL_PLATFORM_FOOTER_END = "<!--/platform-footer-->";

export function stripPlatformFooter(html: string): string {
  const start = html.indexOf(EMAIL_PLATFORM_FOOTER_START);
  const end = html.indexOf(EMAIL_PLATFORM_FOOTER_END);
  if (start === -1 || end === -1 || end < start) return html;
  return html.slice(0, start) + html.slice(end + EMAIL_PLATFORM_FOOTER_END.length);
}

/**
 * Nadawca z nazwą wydarzenia zamiast nazwy platformy: "Eventro <no-reply@eventro.pl>" →
 * "Nazwa wydarzenia <no-reply@eventro.pl>". Adres zostaje (zweryfikowana domena wysyłki).
 * Nazwa w cudzysłowie, bez znaków, które psują nagłówek.
 */
export function fromWithDisplayName(from: string, displayName: string): string {
  const match = /<([^<>\s]+)>\s*$/.exec(from);
  const address = match ? match[1] : from.trim();
  const name = displayName.replace(/["\\<>\r\n]/g, "").replace(/\s+/g, " ").trim().slice(0, 70);
  return name ? `"${name}" <${address}>` : from;
}

/** Tytuł strony: przy white-label bez dopisku „· Eventro” (szablon z app/layout.tsx). */
export function pageTitle(title: string, hidden: boolean): string | { absolute: string } {
  return hidden ? { absolute: title } : title;
}
