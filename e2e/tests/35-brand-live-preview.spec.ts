import { expect, test } from "@playwright/test";
import { admin, loginWithMagicLink, state } from "../helpers";

// Branding: pełny podgląd strony wydarzenia w ramce (tryb podglądu organizatora). Niezapisany kolor
// i wybrane, jeszcze niewgrane logo pojawiają się na żywo; nic nie trafia do bazy przed zapisem.

test.use({ storageState: { cookies: [], origins: [] } });
const RUN = Date.now().toString(36);
// 8×8 PNG (czerwony kwadrat).
const PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAgAAAAICAIAAABLbSncAAAAEklEQVR4nGP4z8CAFWEXHbQSACj/P8Fu7N9hAAAAAElFTkSuQmCC",
  "base64",
);

test("Branding: kolor i logo na żywo w podglądzie strony, bez zapisu do bazy", async ({ browser }) => {
  test.setTimeout(120_000);
  const db = admin();
  const { data: open } = await db.from("events").select("organization_id, starts_at, ends_at").eq("id", state().events.open.id).single();
  const { data: ev, error } = await db
    .from("events")
    .insert({
      organization_id: open!.organization_id,
      name: `E2E Branding ${RUN}`,
      slug: `e2e-brand-${RUN}`,
      status: "draft",
      timezone: "Europe/Warsaw",
      starts_at: open!.starts_at,
      ends_at: open!.ends_at,
    })
    .select("id, slug")
    .single();
  if (error) throw new Error(error.message);

  const ctx = await browser.newContext({ viewport: { width: 1400, height: 1000 } });
  const page = await ctx.newPage();
  await loginWithMagicLink(page, "/login", state().organizerEmail);
  await page.goto(`/admin/events/${ev.id}/settings?tab=branding`);

  const frame = page.frameLocator('iframe[title="Podgląd strony wydarzenia"]');
  await expect(frame.getByRole("heading", { level: 1, name: `E2E Branding ${RUN}` })).toBeVisible({ timeout: 20_000 });

  // Kolor: od razu w zmiennych strony w ramce.
  const color = page.locator("#primary_color");
  await color.fill("#0f766e");
  const theme = frame.locator("[data-event-theme]");
  await expect
    .poll(async () => theme.evaluate((el) => (el as HTMLElement).style.getPropertyValue("--primary")))
    .toBe("#0f766e");

  // Logo: wybrany plik widać w ramce przed wgraniem.
  await page.locator("#logo").setInputFiles({ name: "logo.png", mimeType: "image/png", buffer: PNG });
  const logo = frame.locator("img[data-brand-logo]").first();
  await expect(logo).toBeVisible();
  await expect.poll(async () => logo.getAttribute("src")).toMatch(/^blob:/);
  expect(await logo.evaluate((img) => (img as HTMLImageElement).naturalWidth)).toBe(8);

  // Telefon: ta sama strona w węższej ramce, stan podglądu zachowany.
  await page.getByRole("button", { name: "Telefon" }).click();
  await expect
    .poll(async () => frame.locator("[data-event-theme]").evaluate((el) => (el as HTMLElement).style.getPropertyValue("--primary")), { timeout: 20_000 })
    .toBe("#0f766e");
  await expect(frame.locator("img[data-brand-logo]").first()).toBeVisible();

  // Nic nie zapisane.
  const { data: saved } = await db.from("events").select("primary_color, logo_url").eq("id", ev.id).single();
  expect(saved).toEqual({ primary_color: null, logo_url: null });

  // Zwykły podgląd w nowej karcie (poza ramką) nie przyjmuje komunikatów i pokazuje stan z bazy.
  await page.goto(`/e/${ev.slug}?preview=1`);
  await expect(page.locator("img[data-brand-logo]")).toBeHidden();
});

test("Strona wydarzenia: wybrany baner od razu w podglądzie (wydarzenie bez baneru)", async ({ browser }) => {
  test.setTimeout(120_000);
  const db = admin();
  const { data: open } = await db.from("events").select("organization_id, starts_at, ends_at").eq("id", state().events.open.id).single();
  const { data: ev, error } = await db
    .from("events")
    .insert({
      organization_id: open!.organization_id,
      name: `E2E Baner ${RUN}`,
      slug: `e2e-baner-${RUN}`,
      status: "draft",
      timezone: "Europe/Warsaw",
      starts_at: open!.starts_at,
      ends_at: open!.ends_at,
    })
    .select("id")
    .single();
  if (error) throw new Error(error.message);

  const ctx = await browser.newContext({ viewport: { width: 1400, height: 1000 } });
  const page = await ctx.newPage();
  await loginWithMagicLink(page, "/login", state().organizerEmail);
  await page.goto(`/admin/events/${ev.id}/content`);
  await expect(page.locator('iframe[title="Podgląd strony wydarzenia"]')).toHaveCount(0);

  await page.locator("#banner").setInputFiles({ name: "baner.png", mimeType: "image/png", buffer: PNG });
  await expect(page.getByText("Podgląd wybranego pliku. Wgraj baner, żeby zapisać zmianę.")).toBeVisible();
  await expect(page.getByRole("img", { name: "Baner eventu" })).toHaveAttribute("src", /^blob:/);

  const frame = page.frameLocator('iframe[title="Podgląd strony wydarzenia"]');
  const banner = frame.locator("img[data-brand-banner]").first();
  await expect(banner).toBeAttached({ timeout: 20_000 });
  await expect.poll(async () => banner.getAttribute("src"), { timeout: 10_000 }).toMatch(/^blob:/);
  expect(await banner.evaluate((img) => (img as HTMLImageElement).naturalWidth)).toBe(8);

  const { data: saved } = await db.from("events").select("banner_url").eq("id", ev.id).single();
  expect(saved?.banner_url).toBeNull();
  // Bez podglądu organizatora parametr nie zmienia układu strony.
  const anonPage = await (await browser.newContext()).newPage();
  await db.from("events").update({ status: "published" }).eq("id", ev.id);
  await anonPage.goto(`/e/e2e-baner-${RUN}?pv_banner=1`);
  await expect(anonPage.locator("img[data-brand-banner]")).toHaveCount(0);
});
