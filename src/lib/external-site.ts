// Strona wydarzenia u organizatora (events.external_site_url) — czysta logika, client-safe.
// Gdy adres jest ustawiony, goście wchodzący na stronę wydarzenia w Eventro trafiają na stronę
// organizatora; rejestracja, kasa, panel uczestnika i linki z maili działają bez zmian.

export const EXTERNAL_SITE_MAX_LENGTH = 500;

export type ExternalSiteResult = { ok: true; value: string | null } | { ok: false; error: string };

/**
 * Normalizuje adres strony organizatora do zapisu. Pusty → null (wyłączenie).
 * Tylko https, bez loginu i hasła w adresie, nie w domenie Eventro (przekierowanie do samego
 * siebie zapętliłoby stronę), do 500 znaków.
 */
export function normalizeExternalSiteUrl(raw: unknown, rootDomain: string): ExternalSiteResult {
  if (raw == null) return { ok: true, value: null };
  if (typeof raw !== "string") return { ok: false, error: "Podaj adres strony." };
  const input = raw.trim();
  if (!input) return { ok: true, value: null };

  let url: URL;
  try {
    url = new URL(/^[a-z][a-z0-9+.-]*:/i.test(input) ? input : `https://${input}`);
  } catch {
    return { ok: false, error: "To nie jest poprawny adres strony." };
  }
  if (url.protocol !== "https:") {
    return { ok: false, error: "Adres musi zaczynać się od https://." };
  }
  if (url.username || url.password) {
    return { ok: false, error: "Adres nie może zawierać loginu ani hasła." };
  }
  const host = url.hostname.toLowerCase();
  if (!host.includes(".") || host === "localhost" || host.endsWith(".")) {
    return { ok: false, error: "To nie jest poprawny adres strony." };
  }
  if (isEventroHost(host, rootDomain)) {
    return { ok: false, error: "Podaj adres własnej strony, nie adres w Eventro." };
  }
  const value = url.toString();
  if (value.length > EXTERNAL_SITE_MAX_LENGTH) {
    return { ok: false, error: `Adres może mieć najwyżej ${EXTERNAL_SITE_MAX_LENGTH} znaków.` };
  }
  return { ok: true, value };
}

/**
 * Adres z bazy gotowy do przekierowania albo null, gdy nie przechodzi tych samych reguł co
 * zapis (np. zmieniony z pominięciem formularza). Używać przy wyświetlaniu strony wydarzenia.
 */
export function validExternalSiteUrl(raw: string | null | undefined, rootDomain: string): string | null {
  if (!raw) return null;
  const result = normalizeExternalSiteUrl(raw, rootDomain);
  return result.ok ? result.value : null;
}

/**
 * Hosty, które prowadzą z powrotem do Eventro (przekierowanie zapętliłoby stronę): domena
 * główna i jej subdomeny oraz adresy wdrożeń Vercel. Własne domeny wydarzeń sprawdza akcja
 * zapisu w bazie (event_custom_domains).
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
 * Czy gość ma trafić na stronę organizatora zamiast strony wydarzenia w Eventro.
 * Każde wydarzenie poza szkicem (także po zakończeniu: strona organizatora zostaje jego
 * wizytówką); podgląd organizatora i zalogowany uczestnik widzą Eventro.
 */
export function shouldSendToExternalSite(event: { status: string; external_site_url?: string | null }): boolean {
  return Boolean(event.external_site_url) && event.status !== "draft";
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
};

/**
 * Uwaga przy linku do kasy biletu (panel „Strona wydarzenia u organizatora”): dlaczego link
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
  if (tt.quantity_total !== null) {
    const sold =
      tt.paid_quantity !== undefined ? tt.paid_quantity + (tt.active_pending_quantity ?? 0) : (tt.quantity_sold ?? 0);
    if (sold >= tt.quantity_total) return { kind: "sold_out" };
  }
  return null;
}
