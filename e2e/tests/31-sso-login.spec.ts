import { expect, test } from "@playwright/test";

// Logowanie przez Google / Microsoft: przyciski na /login (AUTH_OAUTH_PROVIDERS w konfiguracji testów),
// przekierowanie do autoryzacji Supabase z dostawcą, zakresem i powrotem przez /auth/callback (z pakietem),
// komunikat po błędzie od dostawcy. Lokalny Supabase nie ma skonfigurowanych dostawców — samego logowania
// u Google/Microsoft tu nie ma.

const NO_SESSION = { storageState: { cookies: [], origins: [] } };
test.use(NO_SESSION);

async function authorizeUrl(page: import("@playwright/test").Page, button: string): Promise<URL> {
  const request = page.waitForRequest((r) => r.url().includes("/auth/v1/authorize"));
  await page.getByRole("button", { name: button }).click();
  return new URL((await request).url());
}

test("Google: autoryzacja z PKCE i powrotem do panelu", async ({ page }) => {
  await page.goto("/login");
  await expect(page.getByRole("button", { name: "Kontynuuj z Microsoft" })).toBeVisible();
  const url = await authorizeUrl(page, "Kontynuuj z Google");
  expect(url.searchParams.get("provider")).toBe("google");
  expect(url.searchParams.get("code_challenge")).toBeTruthy();
  const back = new URL(url.searchParams.get("redirect_to")!);
  expect(back.pathname).toBe("/auth/callback");
  expect(back.searchParams.get("next")).toBe("/admin");
});

test("Microsoft z wybranym pakietem: zakres email i powrót do dokończenia zakładania konta", async ({ page }) => {
  await page.goto("/login?plan=pro");
  await expect(page.getByText("Pakiet Pro")).toBeVisible();
  const url = await authorizeUrl(page, "Kontynuuj z Microsoft");
  expect(url.searchParams.get("provider")).toBe("azure");
  expect(url.searchParams.get("scopes")).toContain("email");
  const back = new URL(url.searchParams.get("redirect_to")!);
  expect(back.searchParams.get("next")).toContain("plan=pro");
});

test("błąd od dostawcy → komunikat na stronie logowania", async ({ page }) => {
  await page.goto("/auth/callback?error=access_denied&error_description=denied&next=%2Fadmin");
  await expect(page).toHaveURL(/\/login\?blad=sso$/);
  await expect(page.getByRole("alert").filter({ hasText: "Nie udało się zalogować przez Google ani Microsoft" })).toBeVisible();
  await expect(page.getByLabel("E-mail")).toBeVisible();
});
