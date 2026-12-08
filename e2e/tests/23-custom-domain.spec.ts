import { chromium, expect, test, type Browser } from "@playwright/test";
import { APP_PORT } from "../env";
import { admin, loginWithMagicLink, state } from "../helpers";

// Własna domena wydarzenia: host spoza platformy (przeglądarka kieruje go na lokalny serwer)
// pokazuje stronę wydarzenia i jego podstrony; usunięte wydarzenie — 404; zakładka „Domena”
// w Ustawieniach. Integracji z Vercelem w testach nie ma (podłączanie działa tylko na produkcji).

test.describe.configure({ mode: "serial" });

const ORGANIZER_STATE = "e2e/.organizer-23.json";
const RUN = Date.now().toString(36);
const HOST = `konferencja-${RUN}.firma.test`;
const GONE_HOST = `stara-${RUN}.firma.test`;
const UNPROVEN_HOST = `cudza-${RUN}.firma.test`;
let browser: Browser;

test.beforeAll(async () => {
  // Chromium z mapowaniem domen testowych na lokalny serwer aplikacji.
  browser = await chromium.launch({
    executablePath: process.env.PW_CHROMIUM_PATH || undefined,
    args: [`--host-resolver-rules=MAP ${HOST} 127.0.0.1, MAP ${GONE_HOST} 127.0.0.1, MAP ${UNPROVEN_HOST} 127.0.0.1`],
  });
});
test.afterAll(async () => browser?.close());

async function eventWithDomain(key: string, domain: string, extra: Record<string, unknown> = {}, proven = true) {
  const db = admin();
  const { data: org } = await db.from("organizations").select("id").eq("slug", "e2e-org").single();
  const { data: ev, error } = await db
    .from("events")
    .insert({
      organization_id: org!.id,
      slug: `e2e-23-${key}-${RUN}`,
      name: `E2E Domena ${key} ${RUN}`,
      status: "published",
      timezone: "Europe/Warsaw",
      starts_at: new Date(Date.now() + 14 * 864e5).toISOString(),
      ends_at: new Date(Date.now() + 14 * 864e5 + 8 * 36e5).toISOString(),
      location: "Łódź",
      ...extra,
    })
    .select("id, slug, name")
    .single();
  if (error || !ev) throw new Error(`[23] wydarzenie: ${error?.message}`);
  const { error: domainError } = await db.from("event_custom_domains").insert({
    event_id: ev.id,
    domain,
    // Własność potwierdzona rekordem TXT (w testach bez DNS — ustawiamy wprost).
    ownership_verified_at: proven ? new Date().toISOString() : null,
  });
  if (domainError) throw new Error(`[23] domena: ${domainError.message}`);
  return ev;
}

test("strona wydarzenia pod własną domeną (strona główna i rejestracja), usunięte wydarzenie → 404", async () => {
  const ev = await eventWithDomain("aktywna", HOST);
  await eventWithDomain("usunieta", GONE_HOST, { deleted_at: new Date().toISOString() });

  const ctx = await browser.newContext();
  const page = await ctx.newPage();
  await page.goto(`http://${HOST}:${APP_PORT}/`);
  await expect(page.getByRole("heading", { level: 1, name: ev.name })).toBeVisible();

  await page.goto(`http://${HOST}:${APP_PORT}/register`);
  await expect(page).toHaveURL(`http://${HOST}:${APP_PORT}/register`);
  await expect(page.getByText(ev.name).first()).toBeVisible();

  // Stary link z /e/{slug} na własnej domenie też działa (bez podwójnego prefiksu).
  await page.goto(`http://${HOST}:${APP_PORT}/e/${ev.slug}`);
  await expect(page.getByRole("heading", { level: 1, name: ev.name })).toBeVisible();

  const gone = await page.goto(`http://${GONE_HOST}:${APP_PORT}/`);
  expect(gone?.status()).toBe(404);

  // Domena bez potwierdzonej własności (brak rekordu TXT) nie kieruje na wydarzenie.
  const unproven = await eventWithDomain("niepotwierdzona", UNPROVEN_HOST, {}, false);
  const res = await page.goto(`http://${UNPROVEN_HOST}:${APP_PORT}/`);
  expect(res?.status()).toBe(404);
  await expect(page.getByRole("heading", { level: 1, name: unproven.name })).toHaveCount(0);
  await ctx.close();
});

test("logowanie organizatora (sesja dla zakładki Domena)", async ({ page }) => {
  await loginWithMagicLink(page, "/login", state().organizerEmail);
  await expect(page).toHaveURL(/\/admin/);
  await page.context().storageState({ path: ORGANIZER_STATE });
});

test.describe("panel", () => {
  test.use({ storageState: ORGANIZER_STATE });

  test("zakładka Domena w Ustawieniach: podłączona domena i rekord DNS, bez integracji — komunikat", async ({ page }) => {
    const { data: row } = await admin().from("event_custom_domains").select("event_id").eq("domain", HOST).single();
    await page.goto(`/admin/events/${row!.event_id}/settings?tab=domena`);
    await expect(page.getByRole("heading", { name: "Strona i domena" })).toBeVisible();
    // Bez integracji z Vercelem stan „Nie udało się sprawdzić”, ale domena i rekord są widoczne.
    await expect(page.getByText(HOST, { exact: true })).toBeVisible();
    await expect(page.getByText("Nie udało się sprawdzić")).toBeVisible();
    await expect(page.getByRole("cell", { name: "CNAME", exact: true })).toBeVisible();
    await expect(page.getByText("cname.vercel-dns.com", { exact: true })).toBeVisible();
  });
});
