// Server-only module — VERCEL_API_TOKEN nigdy nie trafia do klienta.
// Wywołania tylko z server actions / route handlerów.

const BASE = "https://api.vercel.com";
/** Limit czasu wywołań API: akcje (publikacja, usuwanie) czekają na wynik, więc zawieszone API nie może ich blokować. */
const TIMEOUT_MS = 8000;

/**
 * Zarządzanie subdomenami w projekcie Vercel tylko poza Preview: Preview ma osobną bazę,
 * więc jego wydarzenia nie mogą dodawać ani usuwać domen produkcyjnego projektu.
 */
export function vercelDomainsConfigured(env: Record<string, string | undefined> = process.env): boolean {
  if (env.VERCEL_ENV === "preview" || env.VERCEL_ENV === "development") return false;
  return Boolean(env.VERCEL_API_TOKEN && env.VERCEL_PROJECT_ID);
}

function headers() {
  return {
    Authorization: `Bearer ${process.env.VERCEL_API_TOKEN}`,
    "Content-Type": "application/json",
  };
}

function teamQuery() {
  const teamId = process.env.VERCEL_TEAM_ID;
  return teamId ? `?teamId=${teamId}` : "";
}

function projectPath(suffix = "") {
  const projectId = process.env.VERCEL_PROJECT_ID;
  return `/v10/projects/${projectId}${suffix}${teamQuery()}`;
}

function projectPathV9(suffix = "") {
  const projectId = process.env.VERCEL_PROJECT_ID;
  return `/v9/projects/${projectId}${suffix}${teamQuery()}`;
}

export type DomainResult = { ok: true; alreadyExists?: true } | { ok: false; error: string };
/** "missing" = domeny nie ma w projekcie (404), np. dodanie przy publikacji się nie udało; panel dodaje ją sam (event-subdomain.ts). */
export type DomainStatus = { verified: boolean; name: string } | "missing" | null;

/** Rejestruje domenę w projekcie Vercel. Idempotentna — domain_already_in_use → ok. */
export async function addDomain(host: string): Promise<DomainResult> {
  if (!vercelDomainsConfigured()) {
    return { ok: false, error: "Vercel API not configured" };
  }
  try {
    const res = await fetch(`${BASE}${projectPath("/domains")}`, {
      method: "POST",
      headers: headers(),
      body: JSON.stringify({ name: host }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (res.ok) return { ok: true };
    const body = await res.json().catch(() => ({}));
    // 409 z tym samym projektem = domena już jest → sukces
    if (
      res.status === 409 &&
      (body?.error?.code === "domain_already_in_use" ||
        body?.error?.code === "domain_conflict")
    ) {
      return { ok: true, alreadyExists: true };
    }
    const msg = body?.error?.message ?? `HTTP ${res.status}`;
    console.error(`[vercel-domains] addDomain(${host}) failed: ${msg}`);
    return { ok: false, error: msg };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    console.error(`[vercel-domains] addDomain(${host}) threw: ${msg}`);
    return { ok: false, error: msg };
  }
}

/** Odpina domenę z projektu. Brak domeny (404) → ok. */
export async function removeDomain(host: string): Promise<DomainResult> {
  if (!vercelDomainsConfigured()) {
    return { ok: false, error: "Vercel API not configured" };
  }
  try {
    const suffix = `/domains/${encodeURIComponent(host)}`;
    const res = await fetch(`${BASE}${projectPathV9(suffix)}`, {
      method: "DELETE",
      headers: headers(),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (res.ok || res.status === 404) return { ok: true };
    const body = await res.json().catch(() => ({}));
    const msg = body?.error?.message ?? `HTTP ${res.status}`;
    console.error(`[vercel-domains] removeDomain(${host}) failed: ${msg}`);
    return { ok: false, error: msg };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    console.error(`[vercel-domains] removeDomain(${host}) threw: ${msg}`);
    return { ok: false, error: msg };
  }
}

/** Pobiera status domeny. "missing" przy 404 (brak domeny w projekcie), null przy błędzie lub braku konfiguracji. */
export async function getDomainStatus(host: string): Promise<DomainStatus> {
  if (!vercelDomainsConfigured()) {
    return null;
  }
  try {
    const suffix = `/domains/${encodeURIComponent(host)}`;
    const res = await fetch(`${BASE}${projectPathV9(suffix)}`, {
      headers: headers(),
      // Nie cachujemy statusu — odpytujemy na żywo przy wejściu w panel.
      cache: "no-store",
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (res.status === 404) return "missing";
    if (!res.ok) return null;
    const body = await res.json().catch(() => null);
    if (!body?.name) return null;
    return { name: body.name, verified: body.verified === true };
  } catch {
    return null;
  }
}

export type DomainVerification = { type: string; domain: string; value: string };
export type DomainDetails =
  | { inProject: false }
  | { inProject: true; verified: boolean; verification: DomainVerification[] };

/**
 * Szczegóły domeny w projekcie: czy jest dodana, czy zweryfikowana i — gdy nie — rekordy TXT,
 * którymi organizator potwierdza własność (Vercel wymaga ich, gdy domena jest u kogoś innego).
 * null = błąd albo brak konfiguracji.
 */
export async function getDomainDetails(host: string): Promise<DomainDetails | null> {
  if (!vercelDomainsConfigured()) return null;
  try {
    const res = await fetch(`${BASE}${projectPathV9(`/domains/${encodeURIComponent(host)}`)}`, {
      headers: headers(),
      cache: "no-store",
    });
    if (res.status === 404) return { inProject: false };
    if (!res.ok) return null;
    const body = await res.json().catch(() => null);
    if (!body?.name) return null;
    const verification = Array.isArray(body.verification)
      ? (body.verification as DomainVerification[]).filter((v) => v && typeof v.value === "string")
      : [];
    return { inProject: true, verified: body.verified === true, verification };
  } catch {
    return null;
  }
}

export type DomainConfig = { misconfigured: boolean; cname: string | null; ipv4: string | null };

function firstRecommended(list: unknown): string | null {
  if (!Array.isArray(list)) return null;
  const sorted = [...list].sort((a, b) => (a?.rank ?? 0) - (b?.rank ?? 0));
  const value = sorted[0]?.value;
  if (Array.isArray(value)) return typeof value[0] === "string" ? value[0] : null;
  return typeof value === "string" ? value.replace(/\.$/, "") : null;
}

/** Czy DNS domeny wskazuje na Vercel (misconfigured) i jakie rekordy Vercel zaleca. */
export async function getDomainConfig(host: string): Promise<DomainConfig | null> {
  if (!vercelDomainsConfigured()) return null;
  try {
    const res = await fetch(`${BASE}/v6/domains/${encodeURIComponent(host)}/config${teamQuery()}`, {
      headers: headers(),
      cache: "no-store",
    });
    if (!res.ok) return null;
    const body = await res.json().catch(() => null);
    if (!body) return null;
    return {
      misconfigured: body.misconfigured !== false,
      cname: firstRecommended(body.recommendedCNAME),
      ipv4: firstRecommended(body.recommendedIPv4),
    };
  } catch {
    return null;
  }
}

/** Prosi Vercel o ponowną weryfikację własności domeny (po dodaniu rekordu TXT). */
export async function verifyDomain(host: string): Promise<boolean> {
  if (!vercelDomainsConfigured()) return false;
  try {
    const res = await fetch(`${BASE}${projectPathV9(`/domains/${encodeURIComponent(host)}/verify`)}`, {
      method: "POST",
      headers: headers(),
    });
    if (!res.ok) return false;
    const body = await res.json().catch(() => null);
    return body?.verified === true;
  } catch {
    return false;
  }
}
