import { DAILY_LIMITS, consumeDailyUsage } from "@/lib/usage-limits";
import { createAdminClient } from "@/lib/supabase/admin";
import { hasFeature } from "@/lib/entitlements";
import { apiError, bearerKey, createRateLimiter, hashApiKey } from "@/lib/api-core";

export type ApiKeyContext = { keyId: string; organizationId: string; canWrite: boolean };

/** 120 zapytań na minutę na klucz (na instancję serwera). */
const rateLimit = createRateLimiter(120);
const LAST_USED_EVERY_MS = 60_000;

/**
 * Uwierzytelnienie zapytania /api/v1: klucz z nagłówka → skrót → aktywny klucz w bazie,
 * organizacja niezawieszona, funkcja „api” w pakiecie, limit zapytań. Zwraca kontekst albo
 * gotową odpowiedź błędu (401/403/429).
 */
export async function authenticateApi(
  request: Request,
  opts: { write?: boolean } = {},
): Promise<{ ok: true; ctx: ApiKeyContext } | { ok: false; response: Response }> {
  const key = bearerKey(request.headers.get("authorization"));
  if (!key) {
    return {
      ok: false,
      response: apiError(401, "unauthorized", "Brak albo niepoprawny klucz API (nagłówek Authorization: Bearer evk_…).", {
        "WWW-Authenticate": 'Bearer realm="eventro"',
      }),
    };
  }

  const admin = createAdminClient();
  const { data: row, error } = await admin
    .from("organization_api_keys")
    .select("id, organization_id, can_write, last_used_at")
    .eq("key_hash", hashApiKey(key))
    .is("revoked_at", null)
    .maybeSingle();
  if (error) return { ok: false, response: apiError(500, "server_error", "Błąd serwera. Spróbuj ponownie.") };
  if (!row) return { ok: false, response: apiError(401, "unauthorized", "Klucz API jest nieprawidłowy albo unieważniony.") };

  const limited = rateLimit(row.id as string);
  if (!limited.ok) {
    return {
      ok: false,
      response: apiError(429, "rate_limited", "Za dużo zapytań. Spróbuj za chwilę.", { "Retry-After": String(limited.retryAfter) }),
    };
  }

  const organizationId = row.organization_id as string;
  const [{ data: suspended }, apiEnabled] = await Promise.all([
    admin.from("organization_suspensions").select("organization_id").eq("organization_id", organizationId).maybeSingle(),
    hasFeature(organizationId, "api"),
  ]);
  if (suspended) return { ok: false, response: apiError(403, "forbidden", "Konto organizatora jest zawieszone.") };
  if (!apiEnabled) return { ok: false, response: apiError(403, "plan_required", "API nie jest dostępne w obecnym pakiecie.") };
  if (opts.write && !row.can_write) {
    return { ok: false, response: apiError(403, "forbidden", "Ten klucz ma tylko odczyt. Utwórz klucz z uprawnieniem do zapisu.") };
  }
  // Dzienny limit zapytań na organizację (trwały, wspólny dla wszystkich instancji serwera).
  if (!(await consumeDailyUsage(organizationId, "api_requests"))) {
    return {
      ok: false,
      response: apiError(429, "rate_limited", `Wyczerpano dzienny limit ${DAILY_LIMITS.api_requests} zapytań API. Spróbuj jutro.`),
    };
  }

  const lastUsed = row.last_used_at ? new Date(row.last_used_at as string).getTime() : 0;
  if (Date.now() - lastUsed > LAST_USED_EVERY_MS) {
    // Zapytania Supabase są leniwe — .then() wysyła je bez czekania na wynik.
    admin
      .from("organization_api_keys")
      .update({ last_used_at: new Date().toISOString() })
      .eq("id", row.id)
      .then(
        () => undefined,
        () => undefined,
      );
  }

  return { ok: true, ctx: { keyId: row.id as string, organizationId, canWrite: row.can_write === true } };
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Wydarzenie organizacji klucza (bez usuniętych) albo odpowiedź 404. */
export async function apiEvent(ctx: ApiKeyContext, eventId: string, opts: { write?: boolean } = {}) {
  if (!UUID.test(eventId)) return { ok: false as const, response: apiError(404, "not_found", "Wydarzenie nie istnieje.") };
  const { data } = await createAdminClient()
    .from("events")
    .select("*")
    .eq("id", eventId)
    .eq("organization_id", ctx.organizationId)
    .is("deleted_at", null)
    .maybeSingle();
  if (!data) return { ok: false as const, response: apiError(404, "not_found", "Wydarzenie nie istnieje.") };
  if (opts.write) {
    // Wydarzenie zawieszone przez operatora: odczyt zostaje, zapis (i maile z biletem) — nie.
    const { data: suspended } = await createAdminClient()
      .from("event_suspensions")
      .select("event_id")
      .eq("event_id", eventId)
      .maybeSingle();
    if (suspended) return { ok: false as const, response: apiError(403, "event_suspended", "Wydarzenie jest zawieszone.") };
  }
  return { ok: true as const, event: data as import("@/lib/events").Event };
}
