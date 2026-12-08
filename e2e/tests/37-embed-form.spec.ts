import { expect, test } from "@playwright/test";
import { admin, state } from "../helpers";

// Formularz rejestracji osadzony na stronie organizatora (inna domena): kod z embed.js, rejestracja
// w ramce z podziękowaniem, dopasowanie wysokości, nagłówki ramek, wydarzenie z biletami.

test.use({
  storageState: { cookies: [], origins: [] },
  // Zwykła przeglądarka (HeadlessChrome statystyki pomijają jako robota).
  userAgent: "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
  // Obie domeny testu są lokalne (127.0.0.1 → localhost); Chrome pyta wtedy o zgodę na sieć lokalną.
  // Na produkcji strona organizatora i eventro.pl są publiczne, więc to sprawdzenie nie występuje.
  launchOptions: {
    ...(process.env.PW_CHROMIUM_PATH ? { executablePath: process.env.PW_CHROMIUM_PATH } : {}),
    args: ["--disable-features=LocalNetworkAccessChecks,PrivateNetworkAccessRespectPreflightResults,BlockInsecurePrivateNetworkRequests"],
  },
});
const RUN = Date.now().toString(36);
// Inna domena (origin) niż aplikacja (localhost): 127.0.0.1 — Chrome nie pozwala stronie publicznej
// ładować zasobów z localhost, a na produkcji Eventro ma adres publiczny.
const HOST = "http://127.0.0.1:3100";

async function makeEvent(suffix: string, extra: Record<string, unknown> = {}) {
  const db = admin();
  const { data: open } = await db.from("events").select("organization_id, starts_at, ends_at").eq("id", state().events.open.id).single();
  const { data, error } = await db
    .from("events")
    .insert({
      organization_id: open!.organization_id,
      name: `E2E Osadzony ${suffix} ${RUN}`,
      slug: `e2e-osadzony-${suffix}-${RUN}`,
      status: "published",
      registration_open: true,
      requires_approval: false,
      timezone: "Europe/Warsaw",
      starts_at: open!.starts_at,
      ends_at: open!.ends_at,
      ...extra,
    })
    .select("id, slug, name")
    .single();
  if (error) throw new Error(error.message);
  return data!;
}

test("formularz na stronie organizatora: rejestracja w ramce, wysokość, nagłówki", async ({ page, baseURL }) => {
  test.setTimeout(120_000);
  const ev = await makeEvent("form");

  // Nagłówki: /embed osadzalny z każdej domeny, reszta tylko z Eventro.
  const embedRes = await page.request.get(`/embed/${ev.slug}`);
  expect(embedRes.headers()["x-frame-options"]).toBeUndefined();
  expect(embedRes.headers()["content-security-policy"]).toContain("frame-ancestors *");
  const pageRes = await page.request.get(`/e/${ev.slug}`);
  expect(pageRes.headers()["x-frame-options"]).toBe("SAMEORIGIN");

  await page.route(`${HOST}/zapisy`, (route) =>
    route.fulfill({
      contentType: "text/html",
      body: `<!doctype html><html><body><h1>Strona organizatora</h1>
        <div data-eventro-event="${ev.slug}"></div>
        <script src="${baseURL}/embed.js" async></script></body></html>`,
    }),
  );
  await page.goto(`${HOST}/zapisy`);
  const iframe = page.locator(`iframe[src^="${baseURL}/embed/${ev.slug}"]`);
  await expect(iframe).toBeVisible();
  const frame = page.frameLocator(`iframe[src^="${baseURL}/embed/${ev.slug}"]`);
  await expect(frame.getByText(`Rejestracja: ${ev.name}`)).toBeVisible({ timeout: 20_000 });
  // embed.js dopasował wysokość ramki do treści.
  await expect.poll(async () => iframe.evaluate((el) => (el as HTMLIFrameElement).style.height)).toMatch(/^\d+px$/);

  const email = `osadzony.${RUN}@e2e.test`;
  await frame.getByLabel("Imię *").fill("Ola");
  await frame.getByLabel(/^Nazwisko/).fill("Osadzona");
  await frame.getByLabel(/^E-?mail/i).fill(email);
  await frame.locator("#gdpr_consent").click();
  await frame.getByRole("button", { name: /Zarejestruj/ }).click();
  await expect(frame.getByRole("heading", { name: "Gotowe, Ola!" })).toBeVisible({ timeout: 20_000 });
  // Strona organizatora zostaje na miejscu.
  await expect(page).toHaveURL(`${HOST}/zapisy`);
  await expect(page.getByRole("heading", { name: "Strona organizatora" })).toBeVisible();

  const db = admin();
  const { data: attendee } = await db.from("attendees").select("status, first_name").eq("event_id", ev.id).eq("email", email).single();
  expect(attendee).toMatchObject({ status: "approved", first_name: "Ola" });
  // Odwiedziny i rejestracja w statystykach — źródłem jest strona organizatora.
  await expect
    .poll(async () => {
      const { data } = await db.from("event_page_visits").select("kind, source").eq("event_id", ev.id);
      return (data ?? []).filter((v) => v.source === "127.0.0.1").map((v) => v.kind).sort().join(",");
    }, { timeout: 10_000 })
    .toBe("registration,view");
});

test("wydarzenie z biletami: przycisk zakupu w nowej karcie; szkic: brak formularza", async ({ page }) => {
  const ev = await makeEvent("bilety");
  await admin().from("ticket_types").insert({ event_id: ev.id, name: "Wejściówka", price: 0, currency: "PLN", enabled: true });
  await page.goto(`/embed/${ev.slug}`);
  const buy = page.getByRole("link", { name: /Wybierz bilet/ });
  await expect(buy).toHaveAttribute("target", "_blank");
  await expect(buy).toHaveAttribute("href", new RegExp(`/e/${ev.slug}/checkout$`));

  const draft = await makeEvent("szkic", { status: "draft" });
  const res = await page.goto(`/embed/${draft.slug}`);
  expect(res?.status()).toBe(404);
});
