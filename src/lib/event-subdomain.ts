// Subdomena wydarzenia {slug}.{ROOT_DOMAIN} — powstaje sama dla każdego opublikowanego wydarzenia,
// którego pakiet obejmuje subdomeny. Bez przełącznika: przy publikacji jest dodawana do projektu
// Vercel, a gdy jej brakuje (np. dodanie przepadło), panel organizatora dodaje ją w tle.
// Tylko serwer (token Vercela).

import { hasFeature } from "@/lib/entitlements";
import { addDomain, getDomainStatus, vercelDomainsConfigured } from "@/lib/vercel-domains";

export const SUBDOMAIN_ROOT = process.env.ROOT_DOMAIN ?? "eventro.pl";

export type SubdomainState = "active" | "activating" | "error" | "unknown";

type SubdomainEvent = { slug: string; status: string; organization_id: string };

export function subdomainHost(slug: string): string {
  return `${slug}.${SUBDOMAIN_ROOT}`;
}

const isPublished = (status: string) => status === "published" || status === "live";

/** Czy subdomena dotyczy wydarzenia: opublikowane, pakiet z subdomenami, Vercel skonfigurowany (nie Preview). */
async function applies(event: SubdomainEvent): Promise<boolean> {
  return isPublished(event.status) && vercelDomainsConfigured() && (await hasFeature(event.organization_id, "subdomains"));
}

/** Tylko odczyt stanu (jedno zapytanie do Vercela). "missing" — domeny brak w projekcie. */
export async function readEventSubdomain(event: SubdomainEvent): Promise<SubdomainState | "missing"> {
  if (!(await applies(event))) return "unknown";
  const status = await getDomainStatus(subdomainHost(event.slug));
  if (status === null) return "error";
  if (status === "missing") return "missing";
  return status.verified ? "active" : "activating";
}

/** Dodanie brakującej subdomeny do projektu. Bez kontroli stanu — wywołujący wie, że jej brakuje. */
async function addMissing(host: string): Promise<SubdomainState> {
  const added = await addDomain(host);
  if (!added.ok) return "error";
  const after = await getDomainStatus(host);
  if (after === "missing") {
    // „Już istnieje”, a w projekcie dalej brak — zwykle domena przypięta do innego projektu Vercel.
    console.error(`[subdomain] ${host} still missing after add (taken by another project?)`);
    return "error";
  }
  if (!after) return "error";
  // Świeżo dodana: certyfikat dopiero się wystawia.
  return "activating";
}

/**
 * Sprawdza subdomenę i dodaje ją, jeśli brakuje jej w projekcie Vercel.
 * "unknown" — subdomena nie dotyczy wydarzenia (szkic, pakiet bez subdomen, brak konfiguracji Vercela).
 */
export async function ensureEventSubdomain(event: SubdomainEvent): Promise<SubdomainState> {
  const state = await readEventSubdomain(event);
  return state === "missing" ? addMissing(subdomainHost(event.slug)) : state;
}

// Ostatnie sprawdzenie na host (w obrębie instancji serwera): pulpit nie pyta Vercela przy każdym
// wejściu, a domena zajęta przez inny projekt nie jest dodawana w kółko.
const lastCheck = new Map<string, number>();
export const ENSURE_INTERVAL_MS = 15 * 60_000;

/** Jak ensureEventSubdomain, ale najwyżej raz na 15 minut dla danej subdomeny. null — pominięte. */
export async function ensureEventSubdomainThrottled(
  event: SubdomainEvent,
  now: number = Date.now(),
): Promise<SubdomainState | null> {
  const host = subdomainHost(event.slug);
  const last = lastCheck.get(host);
  if (last !== undefined && now - last < ENSURE_INTERVAL_MS) return null;
  lastCheck.set(host, now);
  if (lastCheck.size > 5000) lastCheck.clear();
  return ensureEventSubdomain(event);
}
