import { createHmac } from "node:crypto";
import { expect, test, type Page } from "@playwright/test";
import { admin, loginWithMagicLink } from "../helpers";

// Weryfikacja dwuetapowa (TOTP): włączenie na /admin/konto, kod przy logowaniu (link z maila → /login/2fa),
// ochrona panelu bez kodu, wyłączenie po podaniu kodu. Kody liczymy w teście z klucza pokazanego na stronie.

const NO_SESSION = { storageState: { cookies: [], origins: [] } };
test.use(NO_SESSION);
const RUN = Date.now().toString(36);

function base32Decode(input: string): Buffer {
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
  let bits = "";
  for (const ch of input.replace(/=+$/, "").toUpperCase()) bits += alphabet.indexOf(ch).toString(2).padStart(5, "0");
  const bytes = [];
  for (let i = 0; i + 8 <= bits.length; i += 8) bytes.push(parseInt(bits.slice(i, i + 8), 2));
  return Buffer.from(bytes);
}

function totpAt(secret: string, step: number): string {
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(step));
  const hmac = createHmac("sha1", base32Decode(secret)).update(counter).digest();
  const offset = hmac[hmac.length - 1] & 0xf;
  const value = (hmac.readUInt32BE(offset) & 0x7fffffff) % 1_000_000;
  return value.toString().padStart(6, "0");
}

/** Kod z okna, którego jeszcze nie użyliśmy (serwer przyjmuje sąsiednie okna). */
function freshCode(secret: string, used: Set<number>): string {
  const now = Math.floor(Date.now() / 1000 / 30);
  const step = [now, now + 1, now - 1].find((s) => !used.has(s))!;
  used.add(step);
  return totpAt(secret, step);
}

async function submitCode(page: Page, label: string | RegExp, code: string, button: string | RegExp) {
  await page.getByLabel(label).fill(code);
  await page.getByRole("button", { name: button }).click();
}

test("2FA: włączenie, kod przy logowaniu, ochrona panelu, wyłączenie", async ({ browser }) => {
  test.setTimeout(120_000);
  const db = admin();
  const email = `dwuetapowa.${RUN}.32@e2e.test`;
  const { data: created, error } = await db.auth.admin.createUser({ email, email_confirm: true });
  if (error) throw new Error(error.message);
  const userId = created.user!.id;
  const { error: orgError } = await db.from("organizations").insert({
    name: `E2E 2FA ${RUN}`,
    slug: `e2e-2fa-${RUN}`,
    owner_user_id: userId,
    billing_email: email,
  });
  if (orgError) throw new Error(orgError.message);
  const used = new Set<number>();

  // 1. Włączenie: QR + klucz, błędny kod, poprawny kod.
  const first = await browser.newContext();
  const page = await first.newPage();
  await loginWithMagicLink(page, "/login", email);
  await expect(page).toHaveURL(/\/admin\/?$/);
  await page.getByRole("link", { name: "Konto i bezpieczeństwo" }).click();
  await expect(page.getByRole("heading", { name: "Konto i bezpieczeństwo" })).toBeVisible();
  await expect(page.getByText("Wyłączona")).toBeVisible();
  await page.getByRole("button", { name: "Włącz weryfikację dwuetapową" }).click();
  await expect(page.getByRole("img", { name: /Kod QR/ })).toBeVisible();
  const secret = (await page.getByTestId("totp-secret").getAttribute("data-secret"))!;
  expect(secret).toMatch(/^[A-Z2-7]+=*$/);
  await submitCode(page, /Wpisz kod, który pokazała aplikacja/, "000000", "Potwierdź i włącz");
  await expect(page.getByRole("alert").filter({ hasText: "Kod jest nieprawidłowy" })).toBeVisible();
  await submitCode(page, /Wpisz kod, który pokazała aplikacja/, freshCode(secret, used), "Potwierdź i włącz");
  await expect(page.getByText("Włączona", { exact: true })).toBeVisible();
  const { data: factors } = await db.auth.admin.mfa.listFactors({ userId });
  expect(factors?.factors.filter((f) => f.status === "verified")).toHaveLength(1);
  // Bieżąca sesja przeszła drugi krok — panel działa dalej.
  await page.goto("/admin");
  await expect(page).toHaveURL(/\/admin\/?$/);
  await first.close();

  // 2. Nowe logowanie linkiem: najpierw kod, bez niego panel niedostępny.
  const second = await browser.newContext();
  const p2 = await second.newPage();
  await loginWithMagicLink(p2, "/login", email);
  await expect(p2).toHaveURL(/\/login\/2fa\?next=%2Fadmin$/);
  await expect(p2.getByRole("heading", { name: "Kod z aplikacji" })).toBeVisible();
  await p2.goto("/admin/konto");
  await expect(p2).toHaveURL(/\/login\/2fa\?next=%2Fadmin%2Fkonto$/);
  await p2.goto("/login");
  await expect(p2).toHaveURL(/\/login\/2fa/);
  await submitCode(p2, "Kod weryfikacyjny", "000000", "Potwierdź i przejdź dalej");
  await expect(p2.getByRole("alert").filter({ hasText: "Kod jest nieprawidłowy" })).toBeVisible();
  await submitCode(p2, "Kod weryfikacyjny", freshCode(secret, used), "Potwierdź i przejdź dalej");
  await expect(p2).toHaveURL(/\/admin\/?$/);
  await p2.goto("/login/2fa");
  await expect(p2).toHaveURL(/\/admin\/?$/);

  // 3. Wyłączenie wymaga kodu.
  await p2.goto("/admin/konto");
  await expect(p2.getByText("Włączona", { exact: true })).toBeVisible();
  await p2.getByRole("button", { name: "Wyłącz weryfikację dwuetapową" }).click();
  await submitCode(p2, /żeby wyłączyć 2FA/, "000000", /^Wyłącz$/);
  await expect(p2.getByRole("alert").filter({ hasText: "Kod jest nieprawidłowy" })).toBeVisible();
  await submitCode(p2, /żeby wyłączyć 2FA/, freshCode(secret, used), /^Wyłącz$/);
  await expect(p2.getByText("Wyłączona")).toBeVisible();
  await second.close();

  // 4. Po wyłączeniu logowanie znów bez kodu.
  const third = await browser.newContext();
  const p3 = await third.newPage();
  await loginWithMagicLink(p3, "/login", email);
  await expect(p3).toHaveURL(/\/admin\/?$/);
  await third.close();
});
