// Prośba o fakturę za bilet — czysta logika (bez bazy), wspólna dla kasy, webhooka, maila i panelu.
//
// Eventro NIE wystawia faktur i nie łączy się z programami księgowymi: zbiera dane nabywcy
// (orders.invoice_data, jsonb z wersją schematu) i informuje organizatora, który sam wystawia
// fakturę w swoim programie i oznacza ją w panelu jako wystawioną.

export const INVOICE_DATA_VERSION = 1;

export type InvoiceBuyerType = "company" | "person";

/** Zapis w orders.invoice_data (wersja 1). */
export type InvoiceDataV1 = {
  v: 1;
  type: InvoiceBuyerType;
  /** Nazwa firmy albo imię i nazwisko osoby prywatnej. */
  name: string;
  /**
   * NIP bez separatorów: 10 cyfr (Polska), z prefiksem kraju UE (np. DE123456789) albo — gdy kraj
   * nabywcy nie jest Polską — zagraniczny numer podatkowy (np. GB123456789). Null dla osoby prywatnej.
   */
  nip: string | null;
  street: string;
  postal_code: string;
  city: string;
  country: string;
  /** Adres, na który organizator prześle fakturę. */
  email: string;
  requested_at: string;
};

export const INVOICE_LIMITS = {
  name: 200,
  street: 200,
  postalCode: 16,
  city: 100,
  country: 60,
  email: 254,
  nip: 20,
} as const;

export const DEFAULT_INVOICE_COUNTRY = "Polska";

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const NIP_WEIGHTS = [6, 5, 7, 2, 3, 4, 5, 6, 7];
/** Kody krajów UE w numerach VAT (Grecja: EL). */
const EU_VAT_PREFIXES = new Set([
  "AT", "BE", "BG", "CY", "CZ", "DE", "DK", "EE", "EL", "ES", "FI", "FR", "HR", "HU", "IE", "IT",
  "LT", "LU", "LV", "MT", "NL", "PT", "RO", "SE", "SI", "SK", "XI",
]);

/** Suma kontrolna polskiego NIP (10 cyfr, bez separatorów). */
export function isValidPolishNip(digits: string): boolean {
  if (!/^\d{10}$/.test(digits)) return false;
  const sum = NIP_WEIGHTS.reduce((acc, w, i) => acc + w * Number(digits[i]), 0);
  const check = sum % 11;
  return check !== 10 && check === Number(digits[9]);
}

export type NipParseResult =
  | { ok: true; value: string; kind: "pl" | "eu" | "foreign" }
  | { ok: false; message: string };

/**
 * NIP z formularza: spacje, myślniki, kropki i ukośniki są pomijane, prefiks PL jest dopuszczalny.
 * Polski NIP — pełna walidacja sumy kontrolnej. NIP UE z prefiksem kraju (np. DE123456789) —
 * tylko podstawowy format (2–12 znaków po prefiksie), bez sprawdzania w VIES. `foreign` (kraj
 * nabywcy inny niż Polska) dopuszcza też numer podatkowy spoza UE (GB, CH, US, NO…): 4–20 liter
 * i cyfr, bez sprawdzania sumy kontrolnej.
 */
export function parseNip(raw: string, opts: { foreign?: boolean } = {}): NipParseResult {
  const compact = raw.replace(/[\s\-./]/g, "").toUpperCase();
  if (!compact) return { ok: false, message: "Podaj NIP." };
  if (compact.length > INVOICE_LIMITS.nip) return { ok: false, message: "NIP jest za długi." };
  const digits = compact.startsWith("PL") ? compact.slice(2) : compact;
  const foreignTaxId = opts.foreign === true && /^[A-Z0-9]{4,20}$/.test(compact) && !compact.startsWith("PL");
  if (/^\d+$/.test(digits)) {
    if (isValidPolishNip(digits)) return { ok: true, value: digits, kind: "pl" };
    return foreignTaxId ? { ok: true, value: compact, kind: "foreign" } : { ok: false, message: "Nieprawidłowy NIP — sprawdź cyfry." };
  }
  const prefix = compact.slice(0, 2);
  if (EU_VAT_PREFIXES.has(prefix) && /^[A-Z]{2}[0-9A-Z+*]{2,12}$/.test(compact)) {
    return { ok: true, value: compact, kind: "eu" };
  }
  if (foreignTaxId) return { ok: true, value: compact, kind: "foreign" };
  return {
    ok: false,
    message: opts.foreign
      ? "Nieprawidłowy numer podatkowy. Podaj numer VAT UE z prefiksem kraju (np. DE123456789) albo numer podatkowy firmy (4–20 liter i cyfr)."
      : "Nieprawidłowy NIP. Polski NIP ma 10 cyfr; NIP z innego kraju UE podaj z prefiksem kraju (np. DE123456789), a dla firmy spoza UE wpisz jej kraj.",
  };
}

/** NIP do wyświetlenia: polski w zapisie 123-456-78-90, unijny i zagraniczny bez zmian. */
export function formatNip(nip: string): string {
  return /^\d{10}$/.test(nip) ? `${nip.slice(0, 3)}-${nip.slice(3, 6)}-${nip.slice(6, 8)}-${nip.slice(8)}` : nip;
}

function isPoland(country: string): boolean {
  const c = country.trim().toLocaleLowerCase("pl-PL");
  return c === "polska" || c === "poland" || c === "pl";
}

type FieldGetter = { get(name: string): FormDataEntryValue | null };

/**
 * Pole tekstowe: białe znaki zwinięte do spacji, znaki sterujące i formatujące (Cc, Cf — np.
 * U+202E odwracający kierunek tekstu, U+200B o zerowej szerokości) usunięte. Inaczej trafiłyby
 * do panelu, maila i CSV (podszywanie się kolejnością znaków, niewidoczne znaki w programie księgowym).
 */
function text(form: FieldGetter, name: string): string {
  const v = form.get(name);
  return typeof v === "string"
    ? v.replace(/\s+/g, " ").replace(/[\p{Cc}\p{Cf}]/gu, "").replace(/ {2,}/g, " ").trim()
    : "";
}

export type InvoiceFormResult =
  | { ok: true; data: InvoiceDataV1 | null }
  | { ok: false; message: string };

/**
 * Dane do faktury z formularza kasy — walidacja po stronie serwera (klientowi nie ufamy).
 * Bez zaznaczonego „Chcę fakturę” → data: null. `buyerEmail` to domyślny adres do faktury.
 */
export function parseInvoiceForm(form: FieldGetter, buyerEmail: string, now = new Date()): InvoiceFormResult {
  const wanted = form.get("invoice_requested");
  if (wanted !== "on" && wanted !== "1") return { ok: true, data: null };

  const type: InvoiceBuyerType = form.get("invoice_type") === "person" ? "person" : "company";
  const name = text(form, "invoice_name");
  const street = text(form, "invoice_street");
  const postalRaw = text(form, "invoice_postal_code");
  const city = text(form, "invoice_city");
  const country = text(form, "invoice_country") || DEFAULT_INVOICE_COUNTRY;
  const email = text(form, "invoice_email") || buyerEmail.trim();

  if (!name) return { ok: false, message: type === "company" ? "Podaj nazwę firmy do faktury." : "Podaj imię i nazwisko do faktury." };
  if (name.length > INVOICE_LIMITS.name) return { ok: false, message: "Nazwa do faktury jest za długa." };

  let nip: string | null = null;
  if (type === "company") {
    const parsed = parseNip(text(form, "invoice_nip"), { foreign: !isPoland(country) });
    if (!parsed.ok) return { ok: false, message: parsed.message };
    nip = parsed.value;
  }

  if (!street) return { ok: false, message: "Podaj ulicę i numer do faktury." };
  if (street.length > INVOICE_LIMITS.street) return { ok: false, message: "Adres do faktury jest za długi." };
  if (!city) return { ok: false, message: "Podaj miasto do faktury." };
  if (city.length > INVOICE_LIMITS.city) return { ok: false, message: "Nazwa miasta jest za długa." };
  if (country.length > INVOICE_LIMITS.country) return { ok: false, message: "Nazwa kraju jest za długa." };

  let postalCode = postalRaw;
  if (isPoland(country)) {
    const digits = postalRaw.replace(/[\s-]/g, "");
    if (!/^\d{5}$/.test(digits)) return { ok: false, message: "Podaj kod pocztowy w formacie 00-000." };
    postalCode = `${digits.slice(0, 2)}-${digits.slice(2)}`;
  } else if (!postalCode || postalCode.length > INVOICE_LIMITS.postalCode || !/^[0-9A-Za-z \-]+$/.test(postalCode)) {
    return { ok: false, message: "Podaj poprawny kod pocztowy." };
  }

  if (!EMAIL_PATTERN.test(email) || email.length > INVOICE_LIMITS.email)
    return { ok: false, message: "Podaj poprawny adres e-mail do faktury." };

  return {
    ok: true,
    data: {
      v: INVOICE_DATA_VERSION,
      type,
      name,
      nip,
      street,
      postal_code: postalCode,
      city,
      country: isPoland(country) ? DEFAULT_INVOICE_COUNTRY : country,
      email,
      requested_at: now.toISOString(),
    },
  };
}

function str(value: unknown, max: number): string | null {
  return typeof value === "string" && value.trim() ? value.trim().slice(0, max) : null;
}

/**
 * Odczyt orders.invoice_data (tolerancyjny: nieznana wersja albo brak pól → null). Wynik jest
 * bezpieczny do wyświetlenia (przycięte długości), ale nadal wymaga escapowania w HTML i CSV.
 */
export function parseStoredInvoiceData(raw: unknown): InvoiceDataV1 | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const r = raw as Record<string, unknown>;
  if (r.v !== 1) return null;
  const type: InvoiceBuyerType = r.type === "person" ? "person" : "company";
  const name = str(r.name, INVOICE_LIMITS.name);
  const email = str(r.email, INVOICE_LIMITS.email);
  if (!name || !email) return null;
  return {
    v: 1,
    type,
    name,
    nip: type === "company" ? str(r.nip, INVOICE_LIMITS.nip) : null,
    street: str(r.street, INVOICE_LIMITS.street) ?? "",
    postal_code: str(r.postal_code, INVOICE_LIMITS.postalCode) ?? "",
    city: str(r.city, INVOICE_LIMITS.city) ?? "",
    country: str(r.country, INVOICE_LIMITS.country) ?? DEFAULT_INVOICE_COUNTRY,
    email,
    requested_at: str(r.requested_at, 40) ?? "",
  };
}

/** Adres w dwóch liniach: „ulica”, „kod miasto[, kraj]” (kraj pomijany dla Polski). */
export function invoiceAddressLines(d: Pick<InvoiceDataV1, "street" | "postal_code" | "city" | "country">): string[] {
  const cityLine = [d.postal_code, d.city].filter(Boolean).join(" ");
  const withCountry = d.country && !isPoland(d.country) ? `${cityLine}, ${d.country}` : cityLine;
  return [d.street, withCountry].filter(Boolean);
}

/**
 * Statusy, w których pieniądze wpłynęły — tylko wtedy faktura ma sens. Wspólne dla maila do
 * organizatora, eksportu CSV i danych nabywcy w panelu (kasa zapisuje invoice_data już przy
 * zamówieniu oczekującym, więc porzucone i nieudane płatności też je mają).
 */
export const INVOICEABLE_ORDER_STATUSES = ["paid", "paid_overbooked", "refunded"] as const;

/** Czy zamówienie w tym statusie jest opłacone (dane do faktury pokazujemy i eksportujemy). */
export function isInvoiceableOrderStatus(status: string): boolean {
  return (INVOICEABLE_ORDER_STATUSES as readonly string[]).includes(status);
}

/** Etykieta typu nabywcy. */
export function invoiceBuyerTypeLabel(type: InvoiceBuyerType): string {
  return type === "company" ? "Firma" : "Osoba prywatna";
}

/** Etykiety statusów zamówienia w eksporcie faktur. */
const ORDER_STATUS_LABEL: Record<string, string> = {
  paid: "opłacone",
  paid_overbooked: "opłacone, bez biletu",
  refunded: "zwrócone",
  cancelled: "anulowane",
  failed: "nieudane",
  pending: "czeka na płatność",
};

export const INVOICE_CSV_HEADER = [
  "Numer zamówienia",
  "Numer transakcji Przelewy24",
  "Status zamówienia",
  "Data płatności",
  "Kwota brutto",
  "Waluta",
  "Bilet",
  "Rodzaj nabywcy",
  "Nabywca",
  "NIP",
  "Ulica i numer",
  "Kod pocztowy",
  "Miasto",
  "Kraj",
  "E-mail do faktury",
  "E-mail kupującego",
  "Faktura wystawiona",
];

export type InvoiceCsvOrder = {
  p24_session_id: string;
  p24_order_id: string | null;
  status: string;
  total_amount: number;
  currency: string | null;
  buyer_email: string;
  invoice_data: unknown;
  invoice_issued_at?: string | null;
};

/**
 * Wiersz eksportu CSV zamówienia z prośbą o fakturę (null = brak poprawnych danych do faktury).
 * Daty sformatowane przez wywołującego (strefa wydarzenia). Kwota jako tekst z przecinkiem —
 * polski Excel. Neutralizację formuł (CSV injection) robi toExcelCsv.
 */
export function invoiceCsvRow(
  order: InvoiceCsvOrder,
  opts: { paidAt: string; issuedAt: string; ticketNames: string },
): string[] | null {
  const d = parseStoredInvoiceData(order.invoice_data);
  if (!d) return null;
  return [
    order.p24_session_id,
    order.p24_order_id ?? "",
    ORDER_STATUS_LABEL[order.status] ?? order.status,
    opts.paidAt,
    (order.total_amount / 100).toFixed(2).replace(".", ","),
    order.currency ?? "PLN",
    opts.ticketNames,
    invoiceBuyerTypeLabel(d.type),
    d.name,
    d.nip ? formatNip(d.nip) : "",
    d.street,
    d.postal_code,
    d.city,
    d.country,
    d.email,
    order.buyer_email,
    opts.issuedAt,
  ];
}
