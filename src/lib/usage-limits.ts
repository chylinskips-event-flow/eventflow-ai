// Dzienne limity użycia na organizację (trwałe, wspólne dla wszystkich instancji serwera).
// Uzupełniają limity minutowe w pamięci: te chronią przed nagłym zalewem, dzienne — przed kosztami.

import { createAdminClient } from "@/lib/supabase/admin";

export const DAILY_LIMITS = {
  /** Wiadomości do asystenta AI. */
  ai_assistant: 200,
  /** Zapytania do API organizatorów (odczyt i zapis). */
  api_requests: 20_000,
  /** Maile z biletem wysłane przez API (dodanie uczestnika z send_ticket). */
  api_ticket_emails: 500,
  /** Maile z biletem partnera (dodanie osoby i ponowna wysyłka w panelu partnera). */
  partner_ticket_emails: 500,
} as const;

export type UsageKind = keyof typeof DAILY_LIMITS;

/**
 * Zużywa jedną jednostkę limitu dziennego. false = limit na dziś wyczerpany.
 * Błąd bazy (np. przed migracją) nie blokuje działania — zapisujemy go w logu i przepuszczamy.
 */
export async function consumeDailyUsage(organizationId: string, kind: UsageKind): Promise<boolean> {
  return consumeDailyUsageKey(organizationId, kind, DAILY_LIMITS[kind]);
}

/**
 * Jak consumeDailyUsage, ale z własnym kluczem i limitem — np. licznik jednego partnera
 * (`partner_ticket_emails:<partner_id>`) w ramach organizacji. Klucz to identyfikatory, nigdy dane osobowe.
 */
export async function consumeDailyUsageKey(organizationId: string, key: string, limit: number): Promise<boolean> {
  const { data, error } = await createAdminClient().rpc("consume_usage", {
    p_org: organizationId,
    p_kind: key,
    p_limit: limit,
  });
  if (error) {
    console.error(`[usage-limits] ${key.split(":")[0]} check failed:`, error.code ?? error.message);
    return true;
  }
  return data === true;
}

/** Sprzątanie liczników starszych niż 35 dni (cron). */
export async function purgeOldUsageCounters(): Promise<void> {
  const cutoff = new Date(Date.now() - 35 * 24 * 3600_000).toISOString().slice(0, 10);
  const { error } = await createAdminClient().from("usage_counters").delete().lt("day", cutoff);
  if (error) console.error("[usage-limits] purge failed:", error.message);
}
