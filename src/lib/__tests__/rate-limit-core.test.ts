import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { consumeRateLimit, rateLimitKey, type RateLimitRpcArgs } from "@/lib/rate-limit-core";

// Ogólny limiter (try_consume_rate_limit): decyzja z wyniku funkcji SQL, fail-open przy błędach,
// w logach tylko kody i nazwy reguł — bez e-maili i IP.

const rules = [
  { name: "email_event", value: "ev1:ania@example.com", limit: 5 },
  { name: "ip_event", value: "ev1:203.0.113.7", limit: 120 },
];

let warn: ReturnType<typeof vi.spyOn>;
let error: ReturnType<typeof vi.spyOn>;
beforeEach(() => {
  warn = vi.spyOn(console, "warn").mockImplementation(() => {});
  error = vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => {
  const logs = JSON.stringify([...warn.mock.calls, ...error.mock.calls]);
  expect(logs).not.toContain("ania@example.com");
  expect(logs).not.toContain("203.0.113.7");
  warn.mockRestore();
  error.mockRestore();
});

function rpcReturning(result: { data: unknown; error: { code?: string | null } | null }) {
  return vi.fn(async (_args: RateLimitRpcArgs) => result);
}

describe("rateLimitKey", () => {
  it("deterministyczny hash, rozdziela zakres i regułę, bez surowej wartości", () => {
    const a = rateLimitKey("registration", "email_global", "ania@example.com");
    expect(a).toBe(rateLimitKey("registration", "email_global", "ania@example.com"));
    expect(a).toMatch(/^[0-9a-f]{64}$/);
    expect(a).not.toBe(rateLimitKey("inquiry", "email_global", "ania@example.com"));
    expect(a).not.toBe(rateLimitKey("registration", "email_event", "ania@example.com"));
    expect(a).not.toContain("ania");
  });
});

describe("consumeRateLimit", () => {
  it("0 → przepuszcza; argumenty rpc: hashe kluczy, limity i okno", async () => {
    const rpc = rpcReturning({ data: 0, error: null });
    expect(await consumeRateLimit(rpc, { scope: "registration", windowSeconds: 600, rules })).toEqual({ allowed: true });
    expect(rpc).toHaveBeenCalledWith({
      p_scope: "registration",
      p_keys: [
        rateLimitKey("registration", "email_event", "ev1:ania@example.com"),
        rateLimitKey("registration", "ip_event", "ev1:203.0.113.7"),
      ],
      p_limits: [5, 120],
      p_window_seconds: 600,
    });
  });

  it("n > 0 → blokuje regułą p_keys[n]; log z nazwą reguły", async () => {
    const decision = await consumeRateLimit(rpcReturning({ data: 2, error: null }), {
      scope: "registration",
      windowSeconds: 600,
      rules,
    });
    expect(decision).toEqual({ allowed: false, rule: "ip_event" });
    expect(String(warn.mock.calls[0][0])).toContain("ip_event");
  });

  it.each(["PGRST202", "42883"])("brak funkcji (%s) → przepuszcza z ostrzeżeniem zawierającym kod", async (code) => {
    const decision = await consumeRateLimit(rpcReturning({ data: null, error: { code } }), {
      scope: "registration",
      windowSeconds: 600,
      rules,
    });
    expect(decision).toEqual({ allowed: true });
    expect(String(warn.mock.calls[0][0])).toContain(code);
    expect(error).not.toHaveBeenCalled();
  });

  it("inny błąd (57014) → przepuszcza, console.error z kodem", async () => {
    const decision = await consumeRateLimit(rpcReturning({ data: null, error: { code: "57014" } }), {
      scope: "registration",
      windowSeconds: 600,
      rules,
    });
    expect(decision).toEqual({ allowed: true });
    expect(String(error.mock.calls[0][0])).toContain("57014");
  });

  it("wyjątek rpc → przepuszcza, bez treści wyjątku w logu", async () => {
    const rpc = vi.fn(async () => {
      throw new Error("fetch failed for ania@example.com");
    });
    expect(await consumeRateLimit(rpc, { scope: "registration", windowSeconds: 600, rules })).toEqual({ allowed: true });
    expect(error).toHaveBeenCalledTimes(1);
  });

  it("pusta lista reguł nie woła rpc", async () => {
    const rpc = rpcReturning({ data: 1, error: null });
    expect(await consumeRateLimit(rpc, { scope: "registration", windowSeconds: 600, rules: [] })).toEqual({ allowed: true });
    expect(rpc).not.toHaveBeenCalled();
  });

  it("failClosed: błąd rpc, brak funkcji i wyjątek → odmowa z regułą „error”", async () => {
    const input = { scope: "gus_lookup", windowSeconds: 60, rules, failClosed: true };
    expect(await consumeRateLimit(rpcReturning({ data: null, error: { code: "57014" } }), input)).toEqual({
      allowed: false,
      rule: "error",
    });
    expect(await consumeRateLimit(rpcReturning({ data: null, error: { code: "PGRST202" } }), input)).toEqual({
      allowed: false,
      rule: "error",
    });
    const thrower = vi.fn(async () => {
      throw new Error("fetch failed for ania@example.com");
    });
    expect(await consumeRateLimit(thrower, input)).toEqual({ allowed: false, rule: "error" });
    expect(String(error.mock.calls[0][0])).toContain("fail-closed");
    // Prawdziwa decyzja bez zmian.
    expect(await consumeRateLimit(rpcReturning({ data: 0, error: null }), input)).toEqual({ allowed: true });
  });
});
