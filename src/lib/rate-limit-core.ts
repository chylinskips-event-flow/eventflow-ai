import { createHash } from "node:crypto";
import { isMissingDbFunction } from "@/lib/db-errors";

// Ogólny limit żądań (okno przesuwne) na funkcji SQL try_consume_rate_limit.
// Czysta logika z wstrzykiwanym rpc — testowalna bez bazy.

export type RateLimitRule = { name: string; value: string; limit: number };

export type RateLimitRpcArgs = {
  p_scope: string;
  p_keys: string[];
  p_limits: number[];
  p_window_seconds: number;
};

export type RateLimitRpc = (
  args: RateLimitRpcArgs,
) => PromiseLike<{ data: unknown; error: { code?: string | null } | null }>;

export type RateLimitDecision = { allowed: true } | { allowed: false; rule: string };

/** Hash klucza limitu: w bazie nie ląduje surowy e-mail ani IP. */
export function rateLimitKey(scope: string, rule: string, value: string): string {
  return createHash("sha256").update(`eventro-rl:${scope}:${rule}:${value}`).digest("hex");
}

/**
 * Zużywa jedno żądanie ze wszystkich reguł naraz (wszystko albo nic).
 * Błąd bazy albo brak funkcji → przepuszczamy (dostępność rejestracji ważniejsza), w logu tylko kod.
 * `failClosed: true` (np. zapytania do zewnętrznego API z limitowanym kluczem) → przy błędzie
 * odmowa z regułą "error".
 */
export async function consumeRateLimit(
  rpc: RateLimitRpc,
  input: { scope: string; windowSeconds: number; rules: RateLimitRule[]; failClosed?: boolean },
): Promise<RateLimitDecision> {
  if (input.rules.length === 0) return { allowed: true };
  const mode = input.failClosed ? "fail-closed" : "fail-open";
  const onError = (): RateLimitDecision => (input.failClosed ? { allowed: false, rule: "error" } : { allowed: true });

  let result: { data: unknown; error: { code?: string | null } | null };
  try {
    result = await rpc({
      p_scope: input.scope,
      p_keys: input.rules.map((r) => rateLimitKey(input.scope, r.name, r.value)),
      p_limits: input.rules.map((r) => r.limit),
      p_window_seconds: input.windowSeconds,
    });
  } catch {
    // Zerwane połączenie itp. — bez treści wyjątku (mogłaby zawierać dane zapytania).
    console.error(`[rate-limit] ${input.scope}: check threw, ${mode}`);
    return onError();
  }

  const { data, error } = result;
  if (error) {
    if (isMissingDbFunction(error)) {
      console.warn(`[rate-limit] ${input.scope}: function missing (${error.code}), ${mode}`);
    } else {
      console.error(`[rate-limit] ${input.scope}: check failed (${error.code ?? "unknown"}), ${mode}`);
    }
    return onError();
  }

  const hit = typeof data === "number" ? data : Number(data);
  if (!Number.isFinite(hit) || hit <= 0) return { allowed: true };
  const rule = input.rules[hit - 1]?.name ?? "unknown";
  // Tylko nazwa reguły — bez e-maila i IP.
  console.warn(`[rate-limit] ${input.scope}: limited by ${rule}`);
  return { allowed: false, rule };
}
