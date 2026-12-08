import { expect, test } from "@playwright/test";
import { admin, loginWithMagicLink, state } from "../helpers";

// Strona wydarzenia u organizatora: organizator podaje adres swojej strony. Gość wchodzący na
// stronę wydarzenia w Eventro widzi stronę pośrednią z adresem (organizacja niezatwierdzona)
// albo trafia tam od razu (307, organizacja zatwierdzona przez operatora). Formularz
// rejestracji, panel uczestnika i podgląd organizatora działają w Eventro, bez indeksowania.
//
// Plik jest niezależny od innych: własne logowanie i własne wydarzenia w organizacji E2E.

test.describe.configure({ mode: "serial" });

const ORGANIZER_STATE = "e2e/.organizer-37.json";
const NO_SESSION = { storageState: { cookies: [], origins: [] } };
const RUN = Date.now().toString(36);
const SITE = `https://konferencja-e2e-${RUN}.example.com/program`;

type Ev = { id: string; slug: string; name: string };
let orgId = "";

function at(daysFromNow: number, hour: number) {
  const d = new Date();
  d.setUTCDate(d.getUTCDate() + daysFromNow);
  d.setUTCHours(hour, 0, 0, 0);
  return d.toISOString();
}

async function organizationId(): Promise<string> {
  if (orgId) return orgId;
  const { data, error } = await admin().from("organizations").select("id").eq("slug", "e2e-org").single();
  if (error || !data) throw new Error(`[37] organizacja E2E: ${error?.message ?? "brak"}`);
  orgId = data.id;
  return orgId;
}

async function createEvent(key: string, extra: Record<string, unknown> = {}): Promise<Ev> {
  const { data, error } = await admin()
    .from("events")
    .insert({
      organization_id: await organizationId(),
      slug: `e2e-37-${key}-${RUN}`,
      name: `E2E37 ${key} ${RUN}`,
      status: "published",
      requires_approval: false,
      timezone: "Europe/Warsaw",
      starts_at: at(16, 8),
      ends_at: at(16, 16),
      location: "Łódź, Hala Expo",
      ...extra,
    })
    .select("id, slug, name")
    .single();
  if (error || !data) throw new Error(`[37] wydarzenie ${key}: ${error?.message ?? "brak"}`);
  return data as Ev;
}

async function externalUrl(id: string) {
  const { data } = await admin().from("events").select("external_site_url").eq("id", id).single();
  return (data as { external_site_url: string | null } | null)?.external_site_url ?? null;
}

let ev: Ev;

// Zatwierdzenie dotyczy całej organizacji E2E — sprzątamy po pliku.
test.afterAll(async () => {
  if (orgId) await admin().from("organization_redirect_trust").delete().eq("organization_id", orgId);
});

test("logowanie organizatora (sesja dla testów strony u organizatora)", async ({ page }) => {
  await organizationId();
  // Zatwierdzenie z przerwanego wcześniejszego przebiegu nie może zmienić wyniku.
  await admin().from("organization_redirect_trust").delete().eq("organization_id", orgId);
  ev = await createEvent("zewn");
  await loginWithMagicLink(page, "/login", state().organizerEmail);
  await expect(page).toHaveURL(/\/admin/);
  await page.context().storageState({ path: ORGANIZER_STATE });
});

test.describe("panel organizatora", () => {
  test.use({ storageState: ORGANIZER_STATE });

  test("ustawienia: błędny adres odrzucony, poprawny zapisany z linkiem do formularza", async ({ page }) => {
    await page.goto(`/admin/events/${ev.id}/settings?tab=domena`);
    const field = page.getByLabel("Adres Twojej strony");

    await field.fill("http://konferencja.pl");
    await page.getByRole("button", { name: "Zapisz adres" }).click();
    await expect(page.getByRole("alert").filter({ hasText: "https://" })).toBeVisible();

    // Adres wdrożenia Vercel prowadzi z powrotem do Eventro (domena główna w E2E to e2e.invalid).
    await field.fill("https://eventro-test.vercel.app/e/cos");
    await page.getByRole("button", { name: "Zapisz adres" }).click();
    await expect(page.getByRole("alert").filter({ hasText: "nie adres w Eventro" })).toBeVisible();
    expect(await externalUrl(ev.id)).toBeNull();

    await field.fill(SITE);
    await page.getByRole("button", { name: "Zapisz adres" }).click();
    await expect.poll(() => externalUrl(ev.id)).toBe(SITE);
    await expect(page.getByText(`/e/${ev.slug}/register`)).toBeVisible();
    await expect(page.getByRole("status").filter({ hasText: "Do czasu zatwierdzenia konta przez Eventro" })).toBeVisible();
  });

  test("podgląd organizatora pokazuje stronę w Eventro", async ({ page }) => {
    const res = await page.goto(`/e/${ev.slug}?preview=1`);
    expect(res?.status()).toBe(200);
    await expect(page.getByRole("heading", { level: 1, name: ev.name })).toBeVisible();
  });
});

test("niezatwierdzony organizator: gość widzi stronę pośrednią z adresem i przyciskiem „Przejdź”", async ({ browser }) => {
  const ctx = await browser.newContext(NO_SESSION);
  const res = await ctx.request.get(`/e/${ev.slug}`, { maxRedirects: 0 });
  expect(res.status()).toBe(200);

  const page = await ctx.newPage();
  await page.goto(`/e/${ev.slug}`);
  await expect(page.getByText(new URL(SITE).host)).toBeVisible();
  await expect(page.getByRole("link", { name: "Przejdź na stronę wydarzenia" })).toHaveAttribute("href", SITE);
  await expect(page.getByRole("link", { name: "Zarejestruj się w Eventro" })).toHaveAttribute(
    "href",
    new RegExp(`/e/${ev.slug}/register$`),
  );
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute("content", /noindex/);
  await ctx.close();
});

test("zatwierdzony organizator: gość trafia od razu na stronę organizatora, rejestracja działa w Eventro", async ({ browser }) => {
  const { error } = await admin().from("organization_redirect_trust").upsert({ organization_id: await organizationId() });
  if (error) throw new Error(`[37] zatwierdzenie: ${error.message}`);

  const ctx = await browser.newContext(NO_SESSION);
  const res = await ctx.request.get(`/e/${ev.slug}`, { maxRedirects: 0 });
  expect(res.status()).toBe(307);
  expect(res.headers()["location"]).toBe(SITE);
  // Potwierdzenie usunięcia danych zostaje w Eventro.
  const deleted = await ctx.request.get(`/e/${ev.slug}?deleted=1`, { maxRedirects: 0 });
  expect(deleted.status()).toBe(200);

  const page = await ctx.newPage();
  const reg = await page.goto(`/e/${ev.slug}/register`);
  expect(reg?.status()).toBe(200);
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute("content", /noindex/);

  // Zapis i panel uczestnika w Eventro (z sesją uczestnik nie jest przekierowywany).
  await page.locator("#first_name").fill("Olga");
  await page.locator("#last_name").fill("Zewnętrzna");
  await page.locator("#email").fill(`olga.zewn.${RUN}@e2e.test`);
  await page.locator("#gdpr_consent").click();
  await page.getByRole("button", { name: "Zarejestruj się" }).click();
  await expect(page).toHaveURL(/\/welcome/);
  await page.goto(`/e/${ev.slug}`);
  await expect(page).toHaveURL(new RegExp(`/e/${ev.slug}$`));
  await expect(page.getByText(/Cześć, Olga/)).toBeVisible();
  await ctx.close();
});

test("szkic nie przekierowuje (adres strony organizatora nie wycieka)", async ({ browser }) => {
  const draft = await createEvent("szkic", { status: "draft", external_site_url: SITE });
  const ctx = await browser.newContext(NO_SESSION);
  const res = await ctx.request.get(`/e/${draft.slug}`, { maxRedirects: 0 });
  expect(res.status()).toBe(200);
  await ctx.close();
});

test.describe("panel organizatora — wyłączenie", () => {
  test.use({ storageState: ORGANIZER_STATE });

  test("„Wróć do strony w Eventro” wyłącza przekierowanie", async ({ page, browser }) => {
    await page.goto(`/admin/events/${ev.id}/settings?tab=domena`);
    await page.getByRole("button", { name: "Wróć do strony w Eventro" }).click();
    await expect.poll(() => externalUrl(ev.id)).toBeNull();

    const ctx = await browser.newContext(NO_SESSION);
    const res = await ctx.request.get(`/e/${ev.slug}`, { maxRedirects: 0 });
    expect(res.status()).toBe(200);
    await ctx.close();
  });
});
