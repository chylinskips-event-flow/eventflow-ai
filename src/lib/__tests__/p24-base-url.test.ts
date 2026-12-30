import { afterEach, describe, expect, it, vi } from "vitest";

// Adres bramki Przelewy24: atrapa z testów E2E (P24_BASE_URL) tylko w trybie sandbox i tylko lokalnie.

vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => ({}) }));
const { getP24BaseUrl, localSandboxOverride } = await import("@/lib/p24");

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("getP24BaseUrl", () => {
  it("bez zmiennej: prawdziwe adresy sandbox i produkcji", () => {
    vi.stubEnv("P24_BASE_URL", "");
    expect(getP24BaseUrl(true)).toBe("https://sandbox.przelewy24.pl");
    expect(getP24BaseUrl(false)).toBe("https://secure.przelewy24.pl");
  });

  it("lokalna atrapa: tylko dla sandbox, produkcja bez zmian", () => {
    vi.stubEnv("P24_BASE_URL", "http://127.0.0.1:3199/");
    expect(getP24BaseUrl(true)).toBe("http://127.0.0.1:3199");
    expect(getP24BaseUrl(false)).toBe("https://secure.przelewy24.pl");
  });

  it.each(["https://evil.example", "http://127.0.0.1.evil.example", "ftp://localhost", "nie-adres", "http://10.0.0.1"])(
    "adres nielokalny albo niepoprawny (%s) jest ignorowany",
    (raw) => {
      expect(localSandboxOverride(raw)).toBeNull();
      vi.stubEnv("P24_BASE_URL", raw);
      expect(getP24BaseUrl(true)).toBe("https://sandbox.przelewy24.pl");
    },
  );
});
