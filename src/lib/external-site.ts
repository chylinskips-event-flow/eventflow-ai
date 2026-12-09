// Własna strona wydarzenia organizatora (poza Eventro) — walidacja adresu. Czysta logika.

export const EXTERNAL_SITE_MAX = 500;

/**
 * Adres strony z formularza: http(s), bez spacji, do 500 znaków. Bez schematu dopisujemy https://.
 * Zwraca znormalizowany adres, null (pole puste) albo błąd.
 */
export function parseExternalSiteUrl(raw: unknown): { ok: true; url: string | null } | { ok: false; message: string } {
  if (typeof raw !== "string" || !raw.trim()) return { ok: true, url: null };
  let value = raw.trim();
  if (!/^https?:\/\//i.test(value)) value = `https://${value}`;
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return { ok: false, message: "Podaj poprawny adres strony, np. https://twojafirma.pl/wydarzenie." };
  }
  if ((url.protocol !== "https:" && url.protocol !== "http:") || !url.hostname.includes(".") || /\s/.test(value)) {
    return { ok: false, message: "Podaj poprawny adres strony, np. https://twojafirma.pl/wydarzenie." };
  }
  const normalized = url.toString();
  if (normalized.length > EXTERNAL_SITE_MAX) return { ok: false, message: "Adres strony jest za długi." };
  return { ok: true, url: normalized };
}

/** Krótka postać adresu do wyświetlenia (bez schematu i końcowego ukośnika). */
export function displaySiteUrl(url: string): string {
  return url.replace(/^https?:\/\//, "").replace(/\/$/, "");
}
