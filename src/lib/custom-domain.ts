import { cache } from "react";
import { resolveTxt } from "node:dns/promises";
import { createAdminClient } from "@/lib/supabase/admin";
import {
  customDomainState,
  ownershipHost,
  ownershipRecord,
  requiredDnsRecord,
  txtRecordsContain,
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
  /** Kod do rekordu TXT potwierdzenia własności. */
  ownership_token: string;
  ownership_verified_at: string | null;
};

/** Domena wydarzenia (service_role — wywoływać po sprawdzeniu właściciela). Błąd/brak tabeli = null. */
export const getEventCustomDomain = cache(async (eventId: string): Promise<CustomDomainRow | null> => {
  const { data, error } = await createAdminClient()
    .from("event_custom_domains")
    .select("event_id, domain, created_at, verified_at, last_checked_at, ownership_token, ownership_verified_at")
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
  /** Nasz rekord TXT potwierdzenia własności; null = już potwierdzona. */
  ownership: DnsRecord | null;
  checkedAt: string | null;
};

/**
 * Stan domeny na żywo z Vercela (projekt + DNS); zapisuje datę sprawdzenia i — przy pierwszym
 * poprawnym wyniku — datę aktywacji (od niej strona używa domeny jako adresu kanonicznego).
 * Utrata poprawnego DNS kasuje aktywację. Brak odpowiedzi Vercela = „unknown”, bez zmian w bazie.
 */
/** Czy w DNS jest nasz rekord TXT z kodem (krótki limit czasu; błąd/brak = nie). */
async function hasOwnershipTxt(domain: string, token: string): Promise<boolean> {
  try {
    const records = await Promise.race([
      resolveTxt(ownershipHost(domain)),
      new Promise<string[][]>((_, reject) => setTimeout(() => reject(new Error("timeout")), 4000)),
    ]);
    return txtRecordsContain(records, token);
  } catch {
    return false;
  }
}

export async function checkCustomDomain(row: CustomDomainRow): Promise<CustomDomainView> {
  const [details, config, txtOk] = await Promise.all([
    getDomainDetails(row.domain),
    getDomainConfig(row.domain),
    row.ownership_verified_at ? Promise.resolve(true) : hasOwnershipTxt(row.domain, row.ownership_token),
  ]);
  const record = requiredDnsRecord(row.domain, { cname: config?.cname, ipv4: config?.ipv4 });
  const ownership = txtOk ? null : ownershipRecord(row.domain, row.ownership_token);
  if (!details) {
    return { domain: row.domain, state: "unknown", record, verification: [], ownership, checkedAt: row.last_checked_at };
  }
  const state = customDomainState({
    inProject: details.inProject,
    ownershipVerified: txtOk,
    verified: details.inProject ? details.verified : false,
    misconfigured: config ? config.misconfigured : null,
  });
  const now = new Date().toISOString();
  const verifiedAt = state === "active" ? (row.verified_at ?? now) : null;
  await createAdminClient()
    .from("event_custom_domains")
    .update({
      last_checked_at: now,
      verified_at: verifiedAt,
      // Potwierdzenie własności zostaje na stałe (rekord TXT można potem usunąć).
      ...(txtOk && !row.ownership_verified_at ? { ownership_verified_at: now } : {}),
    })
    .eq("event_id", row.event_id);
  const verification = details.inProject
    ? details.verification
        .filter((v) => v.type.toUpperCase() === "TXT")
        .map((v) => ({ type: "TXT" as const, name: v.domain, value: v.value }))
    : [];
  return { domain: row.domain, state, record, verification, ownership, checkedAt: now };
}
