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

test("formularz w ramce jest zwarty: pary pól obok siebie, dane opcjonalne zwinięte, wymagane widoczne", async ({ page, baseURL }) => {
  test.setTimeout(90_000);
  const ev = await makeEvent("zwarty", { required_attendee_fields: ["job_title"] });
  await page.route(`${HOST}/waska`, (route) =>
    route.fulfill({
      contentType: "text/html",
      body: `<!doctype html><html><body><div style="width:550px"><div data-eventro-event="${ev.slug}"></div></div>
        <script src="${baseURL}/embed.js" async></script></body></html>`,
    }),
  );
  await page.goto(`${HOST}/waska`);
  const selector = `iframe[src^="${baseURL}/embed/${ev.slug}"]`;
  const frame = page.frameLocator(selector);
  const height = () => page.locator(selector).evaluate((el) => (el as HTMLIFrameElement).offsetHeight);
  const toggle = frame.getByRole("button", { name: "Dodaj więcej informacji (opcjonalnie)" });
  await expect(toggle).toHaveAttribute("aria-expanded", "false", { timeout: 20_000 });

  // Imię i nazwisko w jednym rzędzie; pole wymagane przez organizatora widoczne od razu.
  const first = await frame.getByLabel("Imię *").boundingBox();
  const last = await frame.getByLabel("Nazwisko *").boundingBox();
  expect(Math.abs(first!.y - last!.y)).toBeLessThan(2);
  await expect(frame.getByLabel("Stanowisko *")).toBeVisible();
  await expect(frame.getByLabel("Firma (opcjonalnie)")).toBeHidden();
  await expect.poll(height).toBeLessThan(720);
  const collapsed = await height();

  // Rozwinięcie powiększa ramkę; dane wpisane przed zwinięciem trafiają do zgłoszenia.
  await toggle.click();
  await frame.getByLabel("Firma (opcjonalnie)").fill("Zwarta Sp. z o.o.");
  await expect.poll(height).toBeGreaterThan(collapsed);
  await frame.getByRole("button", { name: "Ukryj dodatkowe informacje" }).click();
  await expect.poll(height).toBe(collapsed);

  const email = `zwarty.${RUN}@e2e.test`;
  await frame.getByLabel("Imię *").fill("Ewa");
  await frame.getByLabel("Nazwisko *").fill("Zwarta");
  await frame.getByLabel(/^E-?mail/i).fill(email);
  await frame.getByLabel("Stanowisko *").fill("Kierowniczka");
  await frame.locator("#gdpr_consent").click();
  await frame.getByRole("button", { name: /Zarejestruj/ }).click();
  await expect(frame.getByRole("heading", { name: "Gotowe, Ewa!" })).toBeVisible({ timeout: 20_000 });
  const { data } = await admin().from("attendees").select("company, job_title").eq("event_id", ev.id).eq("email", email).single();
  expect(data).toEqual({ company: "Zwarta Sp. z o.o.", job_title: "Kierowniczka" });
});

test("wydarzenie z biletami: przycisk zakupu w nowej karcie; szkic: brak formularza", async ({ page }) => {
  const ev = await makeEvent("bilety");
  await admin().from("ticket_types").insert({ event_id: ev.id, name: "Wejściówka", price: 0, currency: "PLN", enabled: true });
  await page.goto(`/embed/${ev.slug}`);
  const buy = page.getByRole("link", { name: /Wybierz bilet/ });
  await expect(buy).toHaveAttribute("target", "_blank");
  await expect(buy).toHaveAttribute("href", new RegExp(`(?:/e)?/${ev.slug}/checkout$`));

  const draft = await makeEvent("szkic", { status: "draft" });
  const res = await page.goto(`/embed/${draft.slug}`);
  expect(res?.status()).toBe(404);
});

test("agenda i prelegenci na stronie organizatora: dwie ramki, treść z panelu, statystyki", async ({ page, baseURL }) => {
  test.setTimeout(90_000);
  const ev = state().events.open;
  const empty = await makeEvent("pusty");

  await page.route(`${HOST}/program`, (route) =>
    route.fulfill({
      contentType: "text/html; charset=utf-8",
      body: `<!doctype html><html><head><meta charset="utf-8"></head><body><h1>Program konferencji</h1>
        <div data-eventro-event="${ev.slug}" data-eventro-view="agenda"></div>
        <div data-eventro-event="${ev.slug}" data-eventro-view="prelegenci"></div>
        <div data-eventro-event="${empty.slug}" data-eventro-view="agenda"></div>
        <div data-eventro-event="${ev.slug}" data-eventro-view="nieznany"></div>
        <script src="${baseURL}/embed.js" async></script></body></html>`,
    }),
  );
  await page.goto(`${HOST}/program`);
  await expect(page.locator("iframe")).toHaveCount(3); // nieznany widok — bez ramki
  await expect(page.locator(`iframe[src="${baseURL}/embed/${ev.slug}/agenda"]`)).toHaveAttribute("title", "Agenda wydarzenia");

  const agenda = page.frameLocator(`iframe[src="${baseURL}/embed/${ev.slug}/agenda"]`);
  await expect(agenda.getByText("Otwarcie konferencji")).toBeVisible({ timeout: 20_000 });
  await expect(agenda.getByText("Panel o przyszłości miast")).toBeVisible();
  await expect(agenda.getByText("Sala A")).toBeVisible();
  await expect(agenda.getByRole("link", { name: /Mojej agendzie/ })).toHaveAttribute("href", new RegExp(`(?:/e)?/${ev.slug}/agenda$`));

  const speakers = page.frameLocator(`iframe[src="${baseURL}/embed/${ev.slug}/prelegenci"]`);
  await expect(speakers.getByText("Anna Prelegentka")).toBeVisible({ timeout: 20_000 });
  await expect(speakers.getByText("Firma B")).toBeVisible();

  const emptyAgenda = page.frameLocator(`iframe[src="${baseURL}/embed/${empty.slug}/agenda"]`);
  await expect(emptyAgenda.getByText("Program pojawi się wkrótce.")).toBeVisible({ timeout: 20_000 });
  // Ramka dopasowana do krótkiej treści (nie zostaje na wysokości początkowej).
  await expect
    .poll(async () => page.locator(`iframe[src="${baseURL}/embed/${empty.slug}/agenda"]`).evaluate((el) => el.getBoundingClientRect().height))
    .toBeLessThan(260);

  // Wysokość ramki dopasowana do treści.
  await expect
    .poll(async () => page.locator(`iframe[src="${baseURL}/embed/${ev.slug}/agenda"]`).evaluate((el) => (el as HTMLIFrameElement).style.height))
    .toMatch(/^\d+px$/);

  // Statystyki: odsłony agendy i prelegentów ze stroną organizatora jako źródłem.
  await expect
    .poll(async () => {
      const { data } = await admin().from("event_page_visits").select("page, kind").eq("event_id", ev.id).eq("source", "127.0.0.1");
      return [...new Set((data ?? []).map((v) => `${v.page}:${v.kind}`))].sort().join(",");
    }, { timeout: 10_000 })
    .toBe("agenda:view,speakers:view");

  // Szkic — 404 także dla agendy i prelegentów.
  const draft = await makeEvent("szkic-agenda", { status: "draft" });
  expect((await page.request.get(`/embed/${draft.slug}/agenda`)).status()).toBe(404);
  expect((await page.request.get(`/embed/${draft.slug}/prelegenci`)).status()).toBe(404);
  // Nagłówki ramek jak dla formularza.
  const res = await page.request.get(`/embed/${ev.slug}/agenda`);
  expect(res.headers()["content-security-policy"]).toContain("frame-ancestors *");
});
