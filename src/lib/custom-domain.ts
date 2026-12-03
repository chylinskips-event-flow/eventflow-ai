import { cache } from "react";
import { createAdminClient } from "@/lib/supabase/admin";
import {
  customDomainState,
  requiredDnsRecord,
  type CustomDomainState,
  type DnsRecord,
} from "@/lib/custom-domain-core";
import { getDomainConfig, getDomainDetails } from "@/lib/vercel-domains";

export type CustomDomainRow = {
  event_id: string;
  domain: string;
  created_at: string;
  verified_at: string | null;
  last_checked_at: string | null;
};

/** Domena wydarzenia (service_role — wywoływać po sprawdzeniu właściciela). Błąd/brak tabeli = null. */
export const getEventCustomDomain = cache(async (eventId: string): Promise<CustomDomainRow | null> => {
  const { data, error } = await createAdminClient()
    .from("event_custom_domains")
    .select("event_id, domain, created_at, verified_at, last_checked_at")
    .eq("event_id", eventId)
    .maybeSingle();
  if (error) return null;
  return (data as CustomDomainRow | null) ?? null;
});

/** Działająca własna domena (adres kanoniczny strony wydarzenia) albo null. */
export async function getActiveCustomDomain(eventId: string): Promise<string | null> {
  const row = await getEventCustomDomain(eventId);
  return row?.verified_at ? row.domain : null;
}

export type CustomDomainView = {
  domain: string;
  state: CustomDomainState | "unknown";
  record: DnsRecord;
  /** Rekordy TXT potwierdzenia własności (gdy Vercel ich wymaga). */
  verification: DnsRecord[];
  checkedAt: string | null;
};

/**
 * Stan domeny na żywo z Vercela (projekt + DNS); zapisuje datę sprawdzenia i — przy pierwszym
 * poprawnym wyniku — datę aktywacji (od niej strona używa domeny jako adresu kanonicznego).
 * Utrata poprawnego DNS kasuje aktywację. Brak odpowiedzi Vercela = „unknown”, bez zmian w bazie.
 */
export async function checkCustomDomain(row: CustomDomainRow): Promise<CustomDomainView> {
  const [details, config] = await Promise.all([getDomainDetails(row.domain), getDomainConfig(row.domain)]);
  const record = requiredDnsRecord(row.domain, { cname: config?.cname, ipv4: config?.ipv4 });
  if (!details) {
    return { domain: row.domain, state: "unknown", record, verification: [], checkedAt: row.last_checked_at };
  }
  const state = customDomainState({
    inProject: details.inProject,
    verified: details.inProject ? details.verified : false,
    misconfigured: config ? config.misconfigured : null,
  });
  const now = new Date().toISOString();
  const verifiedAt = state === "active" ? (row.verified_at ?? now) : null;
  await createAdminClient()
    .from("event_custom_domains")
    .update({ last_checked_at: now, verified_at: verifiedAt })
    .eq("event_id", row.event_id);
  const verification = details.inProject
    ? details.verification
        .filter((v) => v.type.toUpperCase() === "TXT")
        .map((v) => ({ type: "TXT" as const, name: v.domain, value: v.value }))
    : [];
  return { domain: row.domain, state, record, verification, checkedAt: now };
}
