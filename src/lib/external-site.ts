// Własna strona wydarzenia organizatora (poza Eventro) — walidacja adresu i reguły przekierowania.
// Czysta logika, client-safe.
//
// events.external_site_url — adres strony organizatora. Domyślnie tylko link „Oficjalna strona
// wydarzenia”; z events.external_site_redirect goście wchodzący na stronę wydarzenia w Eventro
// trafiają na stronę organizatora (rejestracja, kasa, panel uczestnika i linki z maili działają
// w Eventro bez zmian).

import { effectiveSold } from "@/lib/ticket-availability-core";

export const EXTERNAL_SITE_MAX = 500;

const INVALID = "Podaj poprawny adres strony, np. https://twojafirma.pl/wydarzenie.";

/**
 * Adres strony z formularza: tylko https (baza przyjmuje wyłącznie https://), bez loginu i hasła,
 * do 500 znaków. Bez schematu dopisujemy https://. Z `forRedirect` (włączone przekierowanie gości)
 * dodatkowo nie w domenie Eventro ani na vercel.app — przekierowanie zapętliłoby stronę; sam link
 * „Oficjalna strona wydarzenia” może tam prowadzić.
 * Zwraca znormalizowany adres, null (pole puste) albo błąd.
 */
export function parseExternalSiteUrl(
  raw: unknown,
  rootDomain: string,
  { forRedirect = false }: { forRedirect?: boolean } = {},
): { ok: true; url: string | null } | { ok: false; message: string } {
  if (typeof raw !== "string" || !raw.trim()) return { ok: true, url: null };
  const value = raw.trim();
  if (/\s/.test(value)) return { ok: false, message: INVALID };
  let url: URL;
  try {
    // Schemat tylko z „://” (albo javascript:/mailto: — po dopisaniu https:// i tak odpadną);
    // „konferencja.pl:8443/x” to host z portem, nie schemat.
    url = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(value) ? value : `https://${value}`);
  } catch {
    return { ok: false, message: INVALID };
  }
  if (url.protocol === "http:") return { ok: false, message: "Adres musi zaczynać się od https://." };
  if (url.protocol !== "https:") return { ok: false, message: INVALID };
  if (url.username || url.password) return { ok: false, message: "Adres nie może zawierać loginu ani hasła." };
  const host = url.hostname.toLowerCase();
  if (!host.includes(".") || host.endsWith(".")) return { ok: false, message: INVALID };
  if (forRedirect && isEventroHost(host, rootDomain)) {
    return { ok: false, message: "Przekierować można tylko na własną stronę, nie na adres w Eventro." };
  }
  const normalized = url.toString();
  if (normalized.length > EXTERNAL_SITE_MAX) return { ok: false, message: "Adres strony jest za długi." };
  return { ok: true, url: normalized };
}

/**
 * Adres z bazy gotowy do przekierowania albo null, gdy nie przechodzi tych samych reguł co zapis
 * (np. zmieniony z pominięciem formularza — RLS pozwala organizatorowi na UPDATE własnych wydarzeń).
 */
export function validExternalSiteUrl(raw: string | null | undefined, rootDomain: string): string | null {
  if (!raw) return null;
  const result = parseExternalSiteUrl(raw, rootDomain, { forRedirect: true });
  return result.ok ? result.url : null;
}

/**
 * Hosty, które prowadzą z powrotem do Eventro (przekierowanie zapętliłoby stronę): domena główna
 * i jej subdomeny oraz adresy wdrożeń Vercel. Własne domeny wydarzeń sprawdza akcja zapisu.
 */
export function isEventroHost(host: string, rootDomain: string): boolean {
  const h = host.toLowerCase().replace(/\.+$/, "");
  const root = rootDomain.toLowerCase();
  return h === root || h.endsWith(`.${root}`) || h === "vercel.app" || h.endsWith(".vercel.app");
}

/** Warianty hosta z „www.” i bez — do porównania z własnymi domenami wydarzeń. */
export function hostVariants(host: string): string[] {
  const h = host.toLowerCase().replace(/\.+$/, "");
  const bare = h.startsWith("www.") ? h.slice(4) : h;
  return [bare, `www.${bare}`];
}

/**
 * Czy gość ma trafić na stronę organizatora zamiast strony wydarzenia w Eventro: włączone
 * przekierowanie, ustawiony adres, wydarzenie poza szkicem (także po zakończeniu — strona
 * organizatora zostaje wizytówką). Podgląd organizatora i zalogowany uczestnik widzą Eventro.
 */
export function shouldSendToExternalSite(event: {
  status: string;
  external_site_url?: string | null;
  external_site_redirect?: boolean | null;
}): boolean {
  return Boolean(event.external_site_redirect && event.external_site_url) && event.status !== "draft";
}

/** Krótka postać adresu do wyświetlenia (bez schematu i końcowego ukośnika). */
export function displaySiteUrl(url: string): string {
  return url.replace(/^https?:\/\//, "").replace(/\/$/, "");
}

export type TicketLinkInput = {
  id: string;
  name: string;
  price: number;
  sales_start: string | null;
  sales_end: string | null;
  quantity_total: number | null;
  paid_quantity?: number;
  active_pending_quantity?: number;
  quantity_sold?: number;
  /** Z get_public_ticket_availability — ma pierwszeństwo (ten sam warunek co kasa). */
  effective_sold?: number | null;
};

/**
 * Uwaga przy linku do kasy biletu (adresy do wstawienia na stronie organizatora): dlaczego link
 * teraz nie zadziała. null = bilet można kupić. Daty jako ISO, formatuje wywołujący.
 */
export function ticketLinkNote(
  tt: TicketLinkInput,
  paidTicketsAllowed: boolean,
  now: Date,
): { kind: "paid_locked" } | { kind: "before"; from: string } | { kind: "ended" } | { kind: "sold_out" } | null {
  if (tt.price > 0 && !paidTicketsAllowed) return { kind: "paid_locked" };
  if (tt.sales_start && new Date(tt.sales_start) > now) return { kind: "before", from: tt.sales_start };
  if (tt.sales_end && new Date(tt.sales_end) < now) return { kind: "ended" };
  if (tt.quantity_total !== null && effectiveSold(tt) >= tt.quantity_total) return { kind: "sold_out" };
  return null;
}
