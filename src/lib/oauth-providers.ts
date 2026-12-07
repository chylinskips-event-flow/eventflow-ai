// Logowanie organizatora przez Google / Microsoft (Supabase OAuth). Dostawców włącza się w panelu
// Supabase (Authentication → Sign In / Providers), a w aplikacji zmienną AUTH_OAUTH_PROVIDERS
// (np. "google,azure") — bez niej przyciski się nie pokazują (nieskonfigurowany dostawca kończy się
// błędem po stronie Supabase). Czysta logika.

export type OAuthProvider = "google" | "azure";

export const OAUTH_PROVIDERS: Record<OAuthProvider, { label: string; scopes?: string }> = {
  google: { label: "Google" },
  // Microsoft (Entra ID): adres e-mail wymaga zakresu „email”.
  azure: { label: "Microsoft", scopes: "email" },
};

export const isOAuthProvider = (value: unknown): value is OAuthProvider =>
  typeof value === "string" && Object.hasOwn(OAUTH_PROVIDERS, value);

/** Dostawcy włączeni w tej instalacji (kolejność jak w zmiennej, bez powtórzeń i nieznanych). */
export function enabledOAuthProviders(raw: string | undefined = process.env.AUTH_OAUTH_PROVIDERS): OAuthProvider[] {
  const seen = new Set<OAuthProvider>();
  for (const part of (raw ?? "").split(",")) {
    const key = part.trim().toLowerCase();
    if (key === "microsoft") seen.add("azure");
    else if (isOAuthProvider(key)) seen.add(key);
  }
  return [...seen];
}
