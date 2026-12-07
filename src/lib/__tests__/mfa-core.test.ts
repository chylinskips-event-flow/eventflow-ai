import { describe, expect, it } from "vitest";
import { aalFromAccessToken, hasVerifiedTotp, needsSecondFactor, normalizeTotpCode, requiresSecondFactor, secondFactorPath } from "@/lib/mfa-core";

describe("mfa-core", () => {
  it("2FA włączone tylko z potwierdzonym składnikiem TOTP", () => {
    expect(hasVerifiedTotp(undefined)).toBe(false);
    expect(hasVerifiedTotp([{ factor_type: "totp", status: "unverified" }])).toBe(false);
    expect(hasVerifiedTotp([{ factor_type: "phone", status: "verified" }])).toBe(false);
    expect(hasVerifiedTotp([{ factor_type: "totp", status: "verified" }])).toBe(true);
  });

  it("kod wymagany, gdy konto ma 2FA, a sesja jest na aal1", () => {
    const factors = [{ factor_type: "totp", status: "verified" }];
    expect(needsSecondFactor(factors, "aal1")).toBe(true);
    expect(needsSecondFactor(factors, null)).toBe(true);
    expect(needsSecondFactor(factors, "aal2")).toBe(false);
    expect(needsSecondFactor([], "aal1")).toBe(false);
  });

  it("chronione ścieżki organizatora", () => {
    for (const p of ["/admin", "/admin/konto", "/admin/events/x", "/onboarding", "/start"]) expect(requiresSecondFactor(p)).toBe(true);
    for (const p of ["/", "/login", "/login/2fa", "/administrator", "/partner", "/e/slug"]) expect(requiresSecondFactor(p)).toBe(false);
  });

  it("normalizacja kodu", () => {
    expect(normalizeTotpCode("123 456")).toBe("123456");
    expect(normalizeTotpCode("123-456")).toBe("123456");
    expect(normalizeTotpCode("12345")).toBeNull();
    expect(normalizeTotpCode("abcdef")).toBeNull();
    expect(normalizeTotpCode(null)).toBeNull();
  });

  it("ścieżka kodu zachowuje cel", () => {
    expect(secondFactorPath("/admin/events/1?x=1")).toBe("/login/2fa?next=%2Fadmin%2Fevents%2F1%3Fx%3D1");
  });
});

describe("aalFromAccessToken", () => {
  const token = (payload: object) => `x.${Buffer.from(JSON.stringify(payload)).toString("base64url")}.sig`;
  it("odczytuje poziom sesji", () => {
    expect(aalFromAccessToken(token({ aal: "aal2", sub: "u" }))).toBe("aal2");
    expect(aalFromAccessToken(token({ sub: "u" }))).toBeNull();
    expect(aalFromAccessToken("zly")).toBeNull();
    expect(aalFromAccessToken(undefined)).toBeNull();
  });
});
