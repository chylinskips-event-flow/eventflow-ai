import { beforeEach, describe, expect, it, vi } from "vitest";
import type { RateLimitRule } from "@/lib/rate-limit-core";
import type { GusLookupResult } from "@/lib/gus-bir";
import {
  GUS_LOOKUP_MAX_PER_IP_PER_MINUTE,
  GUS_MESSAGES,
  gusLookupRateLimit,
  lookupInvoiceCompany,
  type GusRateLimitOutcome,
} from "@/lib/invoice-gus-lookup";

// Moduły z bazą nie są potrzebne (zależności wstrzykiwane), ale import ich nie może łączyć się z Supabase.
const rpcMock = vi.hoisted(() => ({ rpc: (() => {}) as (...args: unknown[]) => unknown }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => ({ rpc: (...a: unknown[]) => rpcMock.rpc(...a) }) }));
vi.mock("@/lib/entitlements", () => ({ hasFeature: async () => true }));


type RateCall = { windowSeconds: number; rules: RateLimitRule[] };

const COMPANY = { name: "GŁÓWNY URZĄD STATYSTYCZNY", street: "ul. Test-Krucza 208", postal_code: "00-925", city: "Warszawa" };

function setup(
  opts: {
    enabled?: boolean;
    eventOk?: boolean;
    minute?: GusRateLimitOutcome;
    day?: GusRateLimitOutcome;
    result?: GusLookupResult;
  } = {},
) {
  const rateCalls: RateCall[] = [];
  const lookupCalls: string[] = [];
  const deps = {
    enabled: () => opts.enabled ?? true,
    isEventAllowed: vi.fn(async () => opts.eventOk ?? true),
    rateLimit: vi.fn(async (input: RateCall) => {
      rateCalls.push(input);
      return input.windowSeconds === 60 ? (opts.minute ?? "ok") : (opts.day ?? "ok");
    }),
    lookup: vi.fn(async (nip: string, o: { beforeRemoteCall?: () => Promise<boolean> } = {}) => {
      lookupCalls.push(nip);
      // Jak lookupCompanyByNip bez pamięci: limit dzienny przed zapytaniem.
      if (o.beforeRemoteCall && !(await o.beforeRemoteCall())) return { status: "unavailable" } as const;
      return opts.result ?? ({ status: "found", company: COMPANY } as const);
    }),
  };
  return { deps, rateCalls, lookupCalls };
}

const headers = (ip?: string) => new Headers(ip ? { "x-forwarded-for": ip } : {});

describe("lookupInvoiceCompany", () => {
  beforeEach(() => vi.clearAllMocks());

  it("znaleziona firma: dane i komunikat; NIP znormalizowany; limit minutowy IP i dzienny", async () => {
    const { deps, rateCalls, lookupCalls } = setup();
    const res = await lookupInvoiceCompany({ slug: "konf", nip: "PL 526-104-08-28", headers: headers("203.0.113.5") }, deps);
    expect(res).toEqual({ status: "found", company: COMPANY, message: GUS_MESSAGES.found, tooLong: [] });
    expect(lookupCalls).toEqual(["5261040828"]);
    expect(deps.isEventAllowed).toHaveBeenCalledWith("konf");
    expect(rateCalls[0]).toEqual({
      windowSeconds: 60,
      rules: [{ name: "ip_minute", value: "203.0.113.5", limit: GUS_LOOKUP_MAX_PER_IP_PER_MINUTE }],
    });
    expect(rateCalls[1].windowSeconds).toBe(24 * 3600);
    expect(rateCalls[1].rules.map((r) => r.name)).toEqual(["global_day", "event_day", "ip_day"]);
  });

  it("zły NIP (suma kontrolna) → komunikat walidacji bez limitu i bez zapytania do GUS", async () => {
    const { deps, rateCalls, lookupCalls } = setup();
    const res = await lookupInvoiceCompany({ slug: "konf", nip: "1234563219", headers: headers("203.0.113.5") }, deps);
    expect(res).toEqual({ status: "error", message: "Nieprawidłowy NIP — sprawdź cyfry.", tone: "error" });
    expect(rateCalls).toHaveLength(0);
    expect(lookupCalls).toHaveLength(0);
    expect(deps.isEventAllowed).not.toHaveBeenCalled();
  });

  it("NIP unijny → tylko polski NIP, bez zapytania", async () => {
    const { deps, lookupCalls } = setup();
    const res = await lookupInvoiceCompany({ slug: "konf", nip: "DE123456789", headers: headers() }, deps);
    expect(res).toEqual({ status: "error", message: GUS_MESSAGES.polishOnly, tone: "error" });
    expect(lookupCalls).toHaveLength(0);
  });

  it("brak klucza GUS → niedostępne, bez zapytania", async () => {
    const { deps, lookupCalls } = setup({ enabled: false });
    const res = await lookupInvoiceCompany({ slug: "konf", nip: "5261040828", headers: headers() }, deps);
    expect(res).toEqual({ status: "error", message: GUS_MESSAGES.unavailable, tone: "warning" });
    expect(lookupCalls).toHaveLength(0);
  });

  it("wydarzenie bez kasy płatnej / nieistniejące → odmowa (bez otwartego pośrednika do GUS)", async () => {
    const { deps, rateCalls, lookupCalls } = setup({ eventOk: false });
    const res = await lookupInvoiceCompany({ slug: "nie-ma", nip: "5261040828", headers: headers("203.0.113.5") }, deps);
    expect(res).toEqual({ status: "error", message: GUS_MESSAGES.notAllowed, tone: "warning" });
    expect(rateCalls).toHaveLength(0);
    expect(lookupCalls).toHaveLength(0);
    // Złe typy argumentów (wywołanie akcji spoza formularza).
    await expect(lookupInvoiceCompany({ slug: 1, nip: "5261040828", headers: headers() }, deps)).resolves.toEqual({
      status: "error",
      message: GUS_MESSAGES.notAllowed,
      tone: "warning",
    });
    await expect(lookupInvoiceCompany({ slug: "konf", nip: null, headers: headers() }, deps)).resolves.toEqual({
      status: "error",
      message: GUS_MESSAGES.notAllowed,
      tone: "warning",
    });
  });

  it("limit minutowy IP wyczerpany → komunikat, bez zapytania do GUS", async () => {
    const { deps, lookupCalls } = setup({ minute: "limited" });
    const res = await lookupInvoiceCompany({ slug: "konf", nip: "5261040828", headers: headers("203.0.113.5") }, deps);
    expect(res).toEqual({ status: "error", message: GUS_MESSAGES.rateLimited, tone: "error" });
    expect(lookupCalls).toHaveLength(0);
  });

  it("awaria limitera minutowego (fail-closed) → „niedostępna”, bez zapytania do GUS", async () => {
    const { deps, lookupCalls } = setup({ minute: "error" });
    const res = await lookupInvoiceCompany({ slug: "konf", nip: "5261040828", headers: headers("203.0.113.5") }, deps);
    expect(res).toEqual({ status: "error", message: GUS_MESSAGES.unavailable, tone: "warning" });
    expect(lookupCalls).toHaveLength(0);
  });

  it("awaria limitera dziennego (fail-closed) → „niedostępna”", async () => {
    const { deps } = setup({ day: "error" });
    const res = await lookupInvoiceCompany({ slug: "konf", nip: "5261040828", headers: headers() }, deps);
    expect(res).toEqual({ status: "error", message: GUS_MESSAGES.unavailable, tone: "warning" });
  });

  it("gusLookupRateLimit: błąd rpc / brak funkcji / wyjątek → \"error\" (fail-closed); decyzja bazy bez zmian", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
    const input = { windowSeconds: 60, rules: [{ name: "ip_minute", value: "203.0.113.5", limit: 10 }] };
    rpcMock.rpc = async () => ({ data: null, error: { code: "PGRST202" } });
    await expect(gusLookupRateLimit(input)).resolves.toBe("error");
    rpcMock.rpc = async () => ({ data: null, error: { code: "57014" } });
    await expect(gusLookupRateLimit(input)).resolves.toBe("error");
    rpcMock.rpc = async () => {
      throw new Error("x");
    };
    await expect(gusLookupRateLimit(input)).resolves.toBe("error");
    rpcMock.rpc = async () => ({ data: 1, error: null });
    await expect(gusLookupRateLimit(input)).resolves.toBe("limited");
    rpcMock.rpc = async () => ({ data: 0, error: null });
    await expect(gusLookupRateLimit(input)).resolves.toBe("ok");
    errorSpy.mockRestore();
    warnSpy.mockRestore();
  });

  it("limiter zawodzi na bazie → lookup nie jest wywoływane", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    rpcMock.rpc = async () => ({ data: null, error: { code: "57014" } });
    const { deps } = setup();
    deps.rateLimit = vi.fn(gusLookupRateLimit);
    const res = await lookupInvoiceCompany({ slug: "konf", nip: "5261040828", headers: headers("203.0.113.5") }, deps);
    expect(res).toEqual({ status: "error", message: GUS_MESSAGES.unavailable, tone: "warning" });
    expect(deps.lookup).not.toHaveBeenCalled();
    errorSpy.mockRestore();
  });

  it("limit dzienny wyczerpany → „chwilowo niedostępna”", async () => {
    const { deps } = setup({ day: "limited" });
    const res = await lookupInvoiceCompany({ slug: "konf", nip: "5261040828", headers: headers("203.0.113.5") }, deps);
    expect(res).toEqual({ status: "error", message: GUS_MESSAGES.unavailable, tone: "warning" });
  });

  it("nieznany IP (lokalnie): bez limitu minutowego i bez reguły IP w limicie dziennym", async () => {
    const { deps, rateCalls } = setup();
    await lookupInvoiceCompany({ slug: "konf", nip: "5261040828", headers: headers() }, deps);
    expect(rateCalls).toHaveLength(1);
    expect(rateCalls[0].rules.map((r) => r.name)).toEqual(["global_day", "event_day"]);
  });

  it("nie znaleziono / GUS niedostępny → neutralne komunikaty", async () => {
    const nf = setup({ result: { status: "not_found" } });
    await expect(lookupInvoiceCompany({ slug: "konf", nip: "1234563218", headers: headers() }, nf.deps)).resolves.toEqual({
      status: "error",
      message: "Nie znaleziono firmy o tym NIP-ie w rejestrze GUS.",
      tone: "warning",
    });
    const un = setup({ result: { status: "unavailable" } });
    await expect(lookupInvoiceCompany({ slug: "konf", nip: "1234563218", headers: headers() }, un.deps)).resolves.toEqual({
      status: "error",
      message: "Usługa GUS chwilowo niedostępna — wpisz dane ręcznie.",
      tone: "warning",
    });
  });

  it("dane dłuższe niż limity formularza → ostrzeżenie i lista pól do skrócenia", async () => {
    const long = { ...COMPANY, name: "X".repeat(201), city: "Y".repeat(101) };
    const { deps } = setup({ result: { status: "found", company: long } });
    const res = await lookupInvoiceCompany({ slug: "konf", nip: "5261040828", headers: headers() }, deps);
    expect(res).toEqual({ status: "found", company: long, message: GUS_MESSAGES.foundTooLong, tooLong: ["name", "city"] });
  });
});
