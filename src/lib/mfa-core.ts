// Weryfikacja dwuetapowa (2FA, kody TOTP z aplikacji uwierzytelniającej) — Supabase MFA.
// Czysta logika: kiedy wymagać drugiego składnika i dokąd przekierować. Testowane jednostkowo.

type FactorLike = { factor_type?: string; status?: string };

/** Czy konto ma włączone 2FA (potwierdzony składnik TOTP). */
export function hasVerifiedTotp(factors: FactorLike[] | null | undefined): boolean {
  return (factors ?? []).some((f) => f.factor_type === "totp" && f.status === "verified");
}

/** Sesja wymaga jeszcze kodu: konto ma 2FA, a bieżące logowanie nie przeszło drugiego kroku (aal1). */
export function needsSecondFactor(factors: FactorLike[] | null | undefined, currentLevel: string | null | undefined): boolean {
  return hasVerifiedTotp(factors) && currentLevel !== "aal2";
}

/** Ścieżki organizatora chronione 2FA (panel, zakładanie organizacji, dokończenie wyboru pakietu). */
export function requiresSecondFactor(pathname: string): boolean {
  return pathname === "/admin" || pathname.startsWith("/admin/") || pathname === "/onboarding" || pathname === "/start";
}

/** Kod z aplikacji: 6 cyfr (spacje i myślniki z kopiowania pomijamy). */
export function normalizeTotpCode(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const code = raw.replace(/[\s-]/g, "");
  return /^\d{6}$/.test(code) ? code : null;
}

/** Strona podania kodu z zachowaniem docelowej ścieżki. */
export const secondFactorPath = (next: string) => `/login/2fa?next=${encodeURIComponent(next)}`;

/**
 * Poziom sesji (`aal`) z tokenu dostępu. Wołać tylko z tokenem, który właśnie sprawdził
 * `getUser()` (serwer Auth) — sam odczyt nie weryfikuje podpisu.
 */
export function aalFromAccessToken(token: string | null | undefined): string | null {
  const payload = token?.split(".")[1];
  if (!payload) return null;
  try {
    const bin = atob(payload.replace(/-/g, "+").replace(/_/g, "/"));
    const json = JSON.parse(new TextDecoder().decode(Uint8Array.from(bin, (c) => c.charCodeAt(0))));
    return typeof json?.aal === "string" ? json.aal : null;
  } catch {
    return null;
  }
}
