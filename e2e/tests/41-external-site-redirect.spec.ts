import { expect, test } from "@playwright/test";
import { admin, loginWithMagicLink, state } from "../helpers";

// Przekierowanie gości na stronę organizatora: przełącznik „Kieruj gości na moją stronę” w karcie
// „Mam własną stronę wydarzenia”. Sam adres to tylko link „Oficjalna strona”. Z przełącznikiem gość
// wchodzący na stronę wydarzenia w Eventro widzi stronę pośrednią z adresem (organizacja
// niezatwierdzona) albo trafia tam od razu (307, organizacja zatwierdzona przez operatora).
// Formularz rejestracji, panel uczestnika i podgląd organizatora działają w Eventro, bez indeksowania.
//
// Plik jest niezależny od innych: własne logowanie i własne wydarzenia w organizacji E2E.

test.describe.configure({ mode: "serial" });

const ORGANIZER_STATE = "e2e/.organizer-41.json";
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
  if (error || !data) throw new Error(`[41] organizacja E2E: ${error?.message ?? "brak"}`);
  orgId = data.id;
  return orgId;
}

async function createEvent(key: string, extra: Record<string, unknown> = {}): Promise<Ev> {
  const { data, error } = await admin()
    .from("events")
    .insert({
      organization_id: await organizationId(),
      slug: `e2e-41-${key}-${RUN}`,
      name: `E2E41 ${key} ${RUN}`,
      status: "published",
      requires_approval: false,
      registration_open: true,
      timezone: "Europe/Warsaw",
      starts_at: at(16, 8),
      ends_at: at(16, 16),
      location: "Łódź, Hala Expo",
      ...extra,
    })
    .select("id, slug, name")
    .single();
  if (error || !data) throw new Error(`[41] wydarzenie ${key}: ${error?.message ?? "brak"}`);
  return data as Ev;
}

async function siteRow(id: string) {
  const { data } = await admin().from("events").select("external_site_url, external_site_redirect").eq("id", id).single();
  return data as { external_site_url: string | null; external_site_redirect: boolean } | null;
}

let ev: Ev;

// Zatwierdzenie dotyczy całej organizacji E2E — sprzątamy po pliku.
test.afterAll(async () => {
  if (orgId) await admin().from("organization_redirect_trust").delete().eq("organization_id", orgId);
});

test("logowanie organizatora (sesja dla testów przekierowania)", async ({ page }) => {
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

  test("adres: http i adres Eventro odrzucone; sam adres nie przekierowuje; przełącznik włącza przekierowanie", async ({ page, browser }) => {
    await page.goto(`/admin/events/${ev.id}/settings?tab=formularz`);
    await page.locator("#own_site").click();
    const field = page.locator("#external_site_url");
    const save = page.getByRole("button", { name: "Zapisz", exact: true });

    await field.fill("http://konferencja.pl");
    await save.click();
    await expect(page.getByRole("alert").filter({ hasText: "https://" })).toBeVisible();

    // Sam adres: link „Oficjalna strona”, strona w Eventro zostaje.
    await field.fill(SITE);
    await save.click();
    await expect.poll(async () => (await siteRow(ev.id))?.external_site_url).toBe(SITE);
    expect((await siteRow(ev.id))?.external_site_redirect).toBe(false);
    const ctx = await browser.newContext(NO_SESSION);
    const plain = await ctx.request.get(`/e/${ev.slug}`, { maxRedirects: 0 });
    expect(plain.status()).toBe(200);
    expect(await plain.text()).toContain("Oficjalna strona wydarzenia");
    await ctx.close();

    // Przełącznik przekierowania: linki do wstawienia i informacja o zatwierdzeniu.
    await page.locator("#external_site_redirect").click();
    await expect(page.getByText(`/${ev.slug}/register`)).toBeVisible();
    await expect(page.getByText(/Do czasu zatwierdzenia konta przez Eventro/)).toBeVisible();

    // Przekierowanie na adres wdrożenia Vercel wróciłoby do Eventro — odrzucone, nic nie zmienione.
    await field.fill("https://eventro-test.vercel.app/e/cos");
    await save.click();
    await expect(page.getByRole("alert").filter({ hasText: "nie na adres w Eventro" })).toBeVisible();
    expect(await siteRow(ev.id)).toEqual({ external_site_url: SITE, external_site_redirect: false });

    await field.fill(SITE);
    await save.click();
    await expect.poll(async () => (await siteRow(ev.id))?.external_site_redirect).toBe(true);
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
    new RegExp(`(?:/e)?/${ev.slug}/register$`),
  );
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute("content", /noindex/);
  await ctx.close();
});

test("zatwierdzony organizator: gość trafia od razu na stronę organizatora, rejestracja działa w Eventro", async ({ browser }) => {
  const { error } = await admin().from("organization_redirect_trust").upsert({ organization_id: await organizationId() });
  if (error) throw new Error(`[41] zatwierdzenie: ${error.message}`);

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
  await expect(page).toHaveURL(new RegExp(`(?:/e)?/${ev.slug}$`));
  await expect(page.getByText(/Cześć, Olga/)).toBeVisible();
  await ctx.close();
});

test("adres na własnej domenie wydarzenia w Eventro (www) nie przekierowuje — bez pętli", async ({ browser }) => {
  const other = await createEvent("domena");
  const domain = `www.${new URL(SITE).hostname}`;
  const { error } = await admin().from("event_custom_domains").insert({ event_id: other.id, domain });
  if (error) throw new Error(`[41] domena: ${error.message}`);
  try {
    const ctx = await browser.newContext(NO_SESSION);
    const res = await ctx.request.get(`/e/${ev.slug}`, { maxRedirects: 0 });
    expect(res.status()).toBe(200);
    await ctx.close();
  } finally {
    await admin().from("event_custom_domains").delete().eq("domain", domain);
  }
});

test("szkic i wydarzenie z samym adresem nie przekierowują", async ({ browser }) => {
  const draft = await createEvent("szkic", { status: "draft", external_site_url: SITE, external_site_redirect: true });
  const linkOnly = await createEvent("link", { external_site_url: SITE });
  const ctx = await browser.newContext(NO_SESSION);
  expect((await ctx.request.get(`/e/${draft.slug}`, { maxRedirects: 0 })).status()).toBe(200);
  expect((await ctx.request.get(`/e/${linkOnly.slug}`, { maxRedirects: 0 })).status()).toBe(200);
  await ctx.close();
});

test("baza nie przyjmie przekierowania bez adresu ani adresu http", async () => {
  const noUrl = await admin().from("events").update({ external_site_redirect: true }).eq("id", (await createEvent("bez")).id);
  expect(noUrl.error?.code).toBe("23514");
  const http = await admin().from("events").update({ external_site_url: "http://konferencja.pl/" }).eq("id", ev.id);
  expect(http.error?.code).toBe("23514");
});

test.describe("panel organizatora — wyłączenie", () => {
  test.use({ storageState: ORGANIZER_STATE });

  test("wyłączenie przełącznika zostawia link, wyłączenie własnej strony czyści oba pola", async ({ page, browser }) => {
    await page.goto(`/admin/events/${ev.id}/settings?tab=formularz`);
    await expect(page.locator("#external_site_redirect")).toHaveAttribute("aria-checked", "true");
    await page.locator("#external_site_redirect").click();
    await page.getByRole("button", { name: "Zapisz", exact: true }).click();
    await expect.poll(async () => (await siteRow(ev.id))?.external_site_redirect).toBe(false);
    expect((await siteRow(ev.id))?.external_site_url).toBe(SITE);

    const ctx = await browser.newContext(NO_SESSION);
    expect((await ctx.request.get(`/e/${ev.slug}`, { maxRedirects: 0 })).status()).toBe(200);
    await ctx.close();

    await page.locator("#own_site").click();
    await page.getByRole("button", { name: "Zapisz", exact: true }).click();
    await expect.poll(async () => (await siteRow(ev.id))?.external_site_url).toBeNull();
    expect((await siteRow(ev.id))?.external_site_redirect).toBe(false);
  });
});
