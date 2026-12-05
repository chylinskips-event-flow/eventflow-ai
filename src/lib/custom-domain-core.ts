// Własna domena wydarzenia — czysta logika (bez I/O, także w przeglądarce).

/** Rekordy DNS Vercela (gdy API nie poda własnych zaleceń). */
export const VERCEL_CNAME_TARGET = "cname.vercel-dns.com";
export const VERCEL_A_RECORD = "76.76.21.21";

// Dwuczłonowe końcówki, przy których „firma.com.pl” to domena główna, nie subdomena.
const TWO_LEVEL_SUFFIXES = new Set([
  "com.pl", "net.pl", "org.pl", "edu.pl", "gov.pl", "info.pl", "biz.pl", "waw.pl", "lodz.pl", "krakow.pl",
  "co.uk", "org.uk", "ac.uk", "com.au", "co.nz", "com.br", "co.jp", "com.ua",
]);

const LABEL = /^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?$/;

/** Z wpisanego tekstu (z https://, ścieżką, portem, wielkimi literami, polskimi znakami) robi nazwę hosta. */
export function normalizeDomain(input: string): string {
  let value = input.trim().toLowerCase();
  if (!value) return "";
  if (!/^[a-z]+:\/\//.test(value)) value = `http://${value}`;
  try {
    return new URL(value).hostname.replace(/\.$/, "");
  } catch {
    return "";
  }
}

export type DomainCheck = { ok: true; domain: string } | { ok: false; error: string };

/** Czy domenę można podpiąć jako własną (format, nie nasza, nie adres IP). */
export function validateCustomDomain(input: string, rootDomain: string): DomainCheck {
  const domain = normalizeDomain(input);
  if (!domain) return { ok: false, error: "Podaj domenę, np. konferencja.twojafirma.pl." };
  if (/^\d+\.\d+\.\d+\.\d+$/.test(domain) || domain.includes(":")) {
    return { ok: false, error: "Podaj nazwę domeny, nie adres IP." };
  }
  const labels = domain.split(".");
  if (labels.length < 2 || domain.length > 253 || !labels.every((l) => LABEL.test(l)) || /^\d+$/.test(labels.at(-1)!)) {
    return { ok: false, error: "To nie wygląda na poprawną domenę, np. konferencja.twojafirma.pl." };
  }
  const root = rootDomain.toLowerCase();
  if (domain === root || domain.endsWith(`.${root}`)) {
    return { ok: false, error: `Adresy w domenie ${root} są już dostępne bez konfiguracji — podaj domenę swojej firmy.` };
  }
  if (domain.endsWith(".vercel.app") || domain === "localhost" || domain.endsWith(".localhost")) {
    return { ok: false, error: "Tej domeny nie można podpiąć." };
  }
  return { ok: true, domain };
}

/** Domena główna (firma.pl) wymaga rekordu A; subdomena (konferencja.firma.pl) — CNAME. */
export function isApexDomain(domain: string): boolean {
  const labels = domain.split(".");
  if (labels.length <= 2) return true;
  return labels.length === 3 && TWO_LEVEL_SUFFIXES.has(labels.slice(1).join("."));
}

export type DnsRecord = { type: "A" | "CNAME" | "TXT"; name: string; value: string };

/** Nazwa rekordu w panelu DNS (część przed domeną główną; „@” dla domeny głównej). */
export function recordName(domain: string): string {
  if (isApexDomain(domain)) return "@";
  const labels = domain.split(".");
  const rootLabels = TWO_LEVEL_SUFFIXES.has(labels.slice(-2).join(".")) ? 3 : 2;
  return labels.slice(0, labels.length - rootLabels).join(".");
}

/** Rekord, który organizator ustawia u swojego dostawcy DNS. */
export function requiredDnsRecord(domain: string, recommended?: { cname?: string | null; ipv4?: string | null }): DnsRecord {
  return isApexDomain(domain)
    ? { type: "A", name: "@", value: recommended?.ipv4 || VERCEL_A_RECORD }
    : { type: "CNAME", name: recordName(domain), value: recommended?.cname || VERCEL_CNAME_TARGET };
}

/**
 * Czy host to własna domena wydarzenia (nie platforma): nie domena główna ani jej subdomeny,
 * nie *.vercel.app i nie localhost. Bez NEXT_PUBLIC_ROOT_DOMAIN (dev) — nigdy.
 */
export function isCustomEventHost(hostname: string, rootDomain: string | undefined): boolean {
  if (!rootDomain) return false;
  const host = hostname.toLowerCase().split(":")[0];
  const root = rootDomain.toLowerCase().split(":")[0];
  if (!host || host === root || host.endsWith(`.${root}`)) return false;
  if (host.endsWith(".vercel.app") || host === "localhost" || host.endsWith(".localhost")) return false;
  if (/^\d+\.\d+\.\d+\.\d+$/.test(host)) return false;
  return true;
}

export type CustomDomainState = "active" | "pending_ownership" | "pending_dns" | "pending_verification" | "error";

/**
 * Stan domeny: dodana w Vercelu, własność potwierdzona naszym rekordem TXT, zweryfikowana
 * przez Vercel, poprawny DNS. Bez potwierdzenia własności domena nie kieruje na wydarzenie.
 */
export function customDomainState(input: {
  inProject: boolean;
  ownershipVerified: boolean;
  verified: boolean;
  misconfigured: boolean | null;
}): CustomDomainState {
  if (!input.inProject) return "error";
  if (!input.ownershipVerified) return "pending_ownership";
  if (!input.verified) return "pending_verification";
  if (input.misconfigured !== false) return "pending_dns";
  return "active";
}

/** Po tylu dniach niezweryfikowana domena przestaje blokować podpięcie jej do innego wydarzenia. */
export const PENDING_DOMAIN_CLAIM_DAYS = 7;

/** Zapis domeny, której własności nikt nie potwierdził (TXT) przez PENDING_DOMAIN_CLAIM_DAYS dni. */
export function isStalePendingClaim(
  row: { verified_at: string | null; created_at: string; ownership_verified_at?: string | null },
  now: number = Date.now(),
): boolean {
  if (row.verified_at || row.ownership_verified_at) return false;
  return now - new Date(row.created_at).getTime() > PENDING_DOMAIN_CLAIM_DAYS * 24 * 3600_000;
}

/** Nazwa rekordu TXT potwierdzenia własności (pełna, do zapytania DNS). */
export const ownershipHost = (domain: string) => `_eventro.${domain}`;

/** Wartość rekordu TXT potwierdzenia własności. */
export const ownershipValue = (token: string) => `eventro-verify=${token}`;

/** Rekord TXT potwierdzenia własności, jak w panelu DNS (nazwa względem domeny głównej). */
export function ownershipRecord(domain: string, token: string): DnsRecord {
  const name = recordName(domain);
  return { type: "TXT", name: name === "@" ? "_eventro" : `_eventro.${name}`, value: ownershipValue(token) };
}

/** Czy wśród rekordów TXT (resolveTxt zwraca fragmenty) jest nasz kod. */
export function txtRecordsContain(records: string[][], token: string): boolean {
  const expected = ownershipValue(token);
  return records.some((chunks) => chunks.join("").trim() === expected);
}
