import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// Reguły limitu rejestracji: normalizacja e-maila, klucze per wydarzenie, pominięcie IP "unknown",
// nadpisanie limitów IP przez env oraz sprzątanie w cronie.

const rpcCalls: { fn: string; args: Record<string, unknown> }[] = [];
const rpcResult = { value: { data: 0 as unknown, error: null as { code?: string } | null } };
const purge = { error: null as { code?: string; message?: string } | null, cutoff: "" };

vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    rpc: async (fn: string, args: Record<string, unknown>) => {
      rpcCalls.push({ fn, args });
      return rpcResult.value;
    },
    from: (table: string) => ({
      delete: () => ({
        lt: async (col: string, value: string) => {
          expect(table).toBe("rate_limit_hits");
          expect(col).toBe("created_at");
          purge.cutoff = value;
          return { error: purge.error };
        },
      }),
    }),
  }),
}));

const mod = await import("@/lib/registration-rate-limit");
const { rateLimitKey } = await import("@/lib/rate-limit-core");

const withIp = (ip: string) => new Headers({ "x-forwarded-for": `${ip}, 10.0.0.1` });

let warn: ReturnType<typeof vi.spyOn>;
let error: ReturnType<typeof vi.spyOn>;
beforeEach(() => {
  rpcCalls.length = 0;
  rpcResult.value = { data: 0, error: null };
  purge.error = null;
  warn = vi.spyOn(console, "warn").mockImplementation(() => {});
  error = vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => {
  vi.unstubAllEnvs();
  const logs = JSON.stringify([...warn.mock.calls, ...error.mock.calls]);
  expect(logs).not.toContain("ania@x.pl");
  expect(logs).not.toContain("198.51.100.4");
  warn.mockRestore();
  error.mockRestore();
});

describe("registrationRateLimitRules", () => {
  it("e-mail znormalizowany: wielkość liter i spacje dają te same klucze", () => {
    const a = mod.registrationRateLimitRules({ eventId: "ev1", email: " Ania@X.pl ", headers: new Headers() });
    const b = mod.registrationRateLimitRules({ eventId: "ev1", email: "ania@x.pl", headers: new Headers() });
    expect(a).toEqual(b);
  });

  it("klucze *_event zawierają wydarzenie; limity domyślne", () => {
    const r = mod.registrationRateLimitRules({ eventId: "ev1", email: "ania@x.pl", headers: withIp("198.51.100.4") });
    expect(r).toEqual([
      { name: "email_event", value: "ev1:ania@x.pl", limit: 5 },
      { name: "email_global", value: "ania@x.pl", limit: 20 },
      { name: "ip_event", value: "ev1:198.51.100.4", limit: 300 },
      { name: "ip_global", value: "198.51.100.4", limit: 600 },
    ]);
  });

  it("IP \"unknown\" (brak nagłówków) pomija reguły IP", () => {
    const r = mod.registrationRateLimitRules({ eventId: "ev1", email: "ania@x.pl", headers: new Headers() });
    expect(r.map((x) => x.name)).toEqual(["email_event", "email_global"]);
  });

  it("limity IP nadpisywane przez env; nieprawidłowe wartości ignorowane", () => {
    vi.stubEnv("REGISTRATION_RATE_LIMIT_IP_PER_EVENT", "5000");
    vi.stubEnv("REGISTRATION_RATE_LIMIT_IP_GLOBAL", " 9000 ");
    expect(mod.registrationIpLimits()).toEqual({ perEvent: 5000, global: 9000 });
    for (const bad of ["", "abc", "0", "-5", "1.5", "1e3", "99999999999999999999"]) {
      vi.stubEnv("REGISTRATION_RATE_LIMIT_IP_PER_EVENT", bad);
      vi.stubEnv("REGISTRATION_RATE_LIMIT_IP_GLOBAL", bad);
      expect(mod.registrationIpLimits()).toEqual({ perEvent: 300, global: 600 });
    }
  });
});

describe("checkRegistrationRateLimit", () => {
  it("woła try_consume_rate_limit z zakresem, oknem 600 s i hashami (bez surowych danych)", async () => {
    vi.stubEnv("REGISTRATION_RATE_LIMIT_IP_PER_EVENT", "700");
    expect(await mod.checkRegistrationRateLimit({ eventId: "ev1", email: "Ania@X.pl", headers: withIp("198.51.100.4") })).toBe(true);
    expect(rpcCalls).toHaveLength(1);
    expect(rpcCalls[0].fn).toBe("try_consume_rate_limit");
    expect(rpcCalls[0].args).toEqual({
      p_scope: "registration",
      p_keys: [
        rateLimitKey("registration", "email_event", "ev1:ania@x.pl"),
        rateLimitKey("registration", "email_global", "ania@x.pl"),
        rateLimitKey("registration", "ip_event", "ev1:198.51.100.4"),
        rateLimitKey("registration", "ip_global", "198.51.100.4"),
      ],
      p_limits: [5, 20, 700, 600],
      p_window_seconds: 600,
    });
    expect(JSON.stringify(rpcCalls)).not.toContain("ania@x.pl");
    expect(JSON.stringify(rpcCalls)).not.toContain("198.51.100.4");
  });

  it("wyczerpany limit → false", async () => {
    rpcResult.value = { data: 3, error: null };
    expect(await mod.checkRegistrationRateLimit({ eventId: "ev1", email: "ania@x.pl", headers: withIp("198.51.100.4") })).toBe(false);
  });

  it("brak funkcji albo błąd bazy → true (fail-open)", async () => {
    rpcResult.value = { data: null, error: { code: "PGRST202" } };
    expect(await mod.checkRegistrationRateLimit({ eventId: "ev1", email: "ania@x.pl", headers: new Headers() })).toBe(true);
    rpcResult.value = { data: null, error: { code: "57014" } };
    expect(await mod.checkRegistrationRateLimit({ eventId: "ev1", email: "ania@x.pl", headers: new Headers() })).toBe(true);
  });

  it("komunikat dla uczestnika", () => {
    expect(mod.REGISTRATION_RATE_LIMITED_MESSAGE).toBe(
      "Zbyt wiele prób rejestracji w krótkim czasie. Odczekaj kilka minut i spróbuj ponownie.",
    );
  });
});

describe("purgeOldRateLimitHits", () => {
  it("usuwa wpisy starsze niż doba", async () => {
    const before = Date.now();
    await mod.purgeOldRateLimitHits();
    const cutoff = Date.parse(purge.cutoff);
    expect(before - cutoff).toBeGreaterThanOrEqual(24 * 3600_000 - 1000);
    expect(before - cutoff).toBeLessThanOrEqual(24 * 3600_000 + 1000);
    expect(warn).not.toHaveBeenCalled();
    expect(error).not.toHaveBeenCalled();
  });

  it.each(["42P01", "PGRST205"])("brak tabeli (%s): ostrzeżenie, bez wyjątku", async (code) => {
    purge.error = { code, message: "relation does not exist" };
    await expect(mod.purgeOldRateLimitHits()).resolves.toBeUndefined();
    expect(String(warn.mock.calls[0][0])).toContain(code);
    expect(error).not.toHaveBeenCalled();
  });

  it("inny błąd: console.error z kodem, bez wyjątku", async () => {
    purge.error = { code: "57014" };
    await mod.purgeOldRateLimitHits();
    expect(String(error.mock.calls[0][0])).toContain("57014");
  });
});
