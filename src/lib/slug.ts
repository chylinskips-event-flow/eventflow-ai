export const SLUG_PATTERN = /^[a-z0-9]+(-[a-z0-9]+)*$/;

/** Maksymalna długość etykiety DNS (RFC 1035). */
export const SLUG_MAX_LENGTH = 63;

/**
 * Nazwy zarezerwowane — nie mogą być adresem wydarzenia. Wydarzenie działa pod eventro.pl/{adres},
 * {adres}.eventro.pl i eventro.pl/e/{adres}, więc lista obejmuje:
 * - subdomeny techniczne (www, api, mail, DKIM…),
 * - ścieżki najwyższego poziomu aplikacji i katalogi w public/ (pilnuje tego test
 *   reserved-slugs.test.ts — nowa strona bez wpisu tutaj nie przejdzie testów),
 * - zapas na przyszłe strony Eventro (blog, pomoc, regulamin…).
 * Wydarzenie, które ma taki adres sprzed rozszerzenia listy, dalej działa pod /e/{adres} i na subdomenie.
 */
export const RESERVED_SLUGS = new Set([
  "www", "admin", "app", "api", "mail", "send", "rsend", "autoconfig", "autodiscover", "static",
  "assets", "cdn", "resend", "e", "g", "p", "auth", "login", "logout", "onboarding", "zaproszenie",
  "partner", "cennik", "embed", "funkcje", "kontakt", "mod", "privacy", "qa", "start", "suspended",
  "terms", "brand", "hero", "fonts", "public", "blog", "pomoc", "help", "faq", "docs",
  "dokumentacja", "regulamin", "polityka-prywatnosci", "prywatnosc", "cookies", "rodo", "o-nas",
  "about", "kariera", "praca", "jobs", "contact", "pricing", "features", "funkcja", "cena", "ceny",
  "logowanie", "rejestracja", "register", "signup", "sign-up", "signin", "sign-in", "konto",
  "account", "ustawienia", "settings", "dashboard", "panel", "organizator", "organizer",
  "organizatorzy", "uczestnik", "participant", "partnerzy", "partners", "sponsor", "sponsorzy",
  "event", "events", "wydarzenie", "wydarzenia", "bilety", "bilet", "tickets", "ticket",
  "checkout", "platnosc", "platnosci", "payment", "payments", "zamowienie", "order", "orders",
  "faktura", "faktury", "invoice", "search", "szukaj", "explore", "odkryj", "kalendarz",
  "calendar", "media", "press", "prasa", "integracje", "integrations", "webhook", "webhooks",
  "oauth", "sso", "mfa", "verify", "weryfikacja", "reset", "haslo", "password", "invite",
  "zaproszenia", "demo", "trial", "status", "support", "wsparcie", "legal", "terms-of-service",
  "sitemap", "rss", "feed", "new", "nowe", "nowy", "home", "index", "eventro", "kontakt-handlowy",
  "case-study", "klienci", "customers", "newsletter", "webinar", "webinary", "szkolenia",
  "konferencje", "raport", "raporty", "pl", "en", "de", "api-docs", "developers", "dev", "test",
  "staging", "preview", "null", "undefined", "404", "500", "_domainkey",
  // Podstrony liczone w statystykach odwiedzin (page-visits-core) — adres nie może ich udawać.
  "agenda", "speakers", "welcome", "zdjecia",
]);

/** Czy adres wydarzenia może działać jako krótki adres eventro.pl/{adres} (poprawny i niezarezerwowany). */
export function isShortEventSlug(slug: string): boolean {
  return SLUG_PATTERN.test(slug) && slug.length <= SLUG_MAX_LENGTH && !RESERVED_SLUGS.has(slug);
}

/** Ścieżka strony wydarzenia: krótka /{adres}, a dla adresu zarezerwowanego — /e/{adres}. */
export function eventPublicPath(slug: string): string {
  return isShortEventSlug(slug) ? `/${slug}` : `/e/${slug}`;
}

/**
 * Waliduje slug przed zapisem do bazy.
 * Zwraca komunikat błędu lub null gdy slug jest poprawny.
 * currentSlug — bieżący adres edytowanego wydarzenia: niezmieniony adres nie jest odrzucany jako
 * zarezerwowany (wydarzenie sprzed rozszerzenia listy dalej da się zapisać).
 */
export function validateSlug(slug: string, currentSlug: string | null = null): string | null {
  if (!SLUG_PATTERN.test(slug)) {
    return "Adres może zawierać tylko małe litery, cyfry i myślniki (np. moj-event).";
  }
  if (slug.length > SLUG_MAX_LENGTH) {
    return `Adres może mieć maksymalnie ${SLUG_MAX_LENGTH} znaków.`;
  }
  if (RESERVED_SLUGS.has(slug) && slug !== currentSlug) {
    return `Adres „${slug}" jest zarezerwowany i nie może być użyty.`;
  }
  return null;
}

const DIACRITICS_PATTERN = /[̀-ͯ]/g;

/**
 * Litery, których NFKD nie rozkłada na literę + znak diakrytyczny (np. „ł” zostawało usunięte:
 * „Łódź” → „odz”) — zamieniamy je ręcznie przed normalizacją.
 */
const TRANSLITERATION: Record<string, string> = {
  ł: "l",
  đ: "d",
  ø: "o",
  æ: "ae",
  œ: "oe",
  ß: "ss",
  þ: "th",
  ð: "d",
  ı: "i",
};

export function slugify(value: string) {
  return value
    .toLowerCase()
    .replace(/[łđøæœßþðı]/g, (ch) => TRANSLITERATION[ch] ?? ch)
    .normalize("NFKD")
    .replace(DIACRITICS_PATTERN, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, SLUG_MAX_LENGTH)
    .replace(/-+$/g, "");
}

/**
 * Porządkowanie wpisu na bieżąco (pole adresu): jak slugify, ale bez obcinania myślnika na
 * końcu — inaczej nie dałoby się wpisać „moj-event” (myślnik znikał po każdym klawiszu).
 * Ostateczne porządkowanie (końcowy myślnik) robi slugify przy zapisie / opuszczeniu pola.
 */
export function sanitizeSlugInput(value: string) {
  return value
    .toLowerCase()
    .replace(/[łđøæœßþðı]/g, (ch) => TRANSLITERATION[ch] ?? ch)
    .normalize("NFKD")
    .replace(DIACRITICS_PATTERN, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+/g, "")
    .slice(0, SLUG_MAX_LENGTH);
}

/** Slug z nazwy; pusta lub nielatynowa nazwa → bezpieczna wartość zastępcza. */
export function slugFromName(name: string, fallback: string): string {
  return slugify(name) || fallback;
}

/**
 * Kolejny kandydat przy kolizji: 1 → sam `base`, 2 → `base-2`, 3 → `base-3`…
 * Base skracany tak, żeby całość mieściła się w limicie długości (etykieta DNS).
 */
export function slugCandidate(base: string, attempt: number): string {
  if (attempt <= 1) return base.slice(0, SLUG_MAX_LENGTH);
  const suffix = `-${attempt}`;
  return `${base.slice(0, SLUG_MAX_LENGTH - suffix.length).replace(/-+$/g, "")}${suffix}`;
}

/**
 * Adres usuniętego wydarzenia: zwalnia pierwotny adres do ponownego użycia, a wpis pozostaje
 * unikalny (id) i poprawny (małe litery, cyfry, myślniki, do SLUG_MAX_LENGTH znaków).
 */
export function deletedEventSlug(slug: string, eventId: string): string {
  const suffix = `-usuniete-${eventId.replace(/[^0-9a-f]/gi, "").slice(0, 8).toLowerCase()}`;
  const base = slug.slice(0, SLUG_MAX_LENGTH - suffix.length).replace(/-+$/, "");
  return `${base}${suffix}`;
}
