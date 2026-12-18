import { createCipheriv, createHash, randomBytes } from "node:crypto";
import { expect, test, type Page } from "@playwright/test";
import { admin, appMails, loginWithMagicLink, state, waitForAppMail } from "../helpers";
import { APP_URL, E2E_P24_ENCRYPTION_KEY } from "../env";

// Prośba o fakturę za bilet: Eventro nie wystawia faktur — zbiera dane nabywcy w kasie, po płatności
// informuje organizatora mailem, a organizator oznacza fakturę w panelu jako wystawioną i eksportuje CSV.
//
// Płatność przez atrapę Przelewy24 (e2e/fake-resend.mjs, P24_BASE_URL w trybie sandbox): kasa rejestruje
// transakcję w atrapie, a powiadomienie o płatności (webhook) wysyła test z podpisem liczonym z CRC.
// Plik jest niezależny od innych: loguje się sam, tworzy własne wydarzenie i konfigurację płatności
// organizacji E2E (usuwaną na końcu — inne pliki zakładają jej brak).
// „Pobierz dane z GUS”: atrapa API BIR1.1 GUS na tym samym serwerze (GUS_BIR_URL w playwright.config.ts).

test.describe.configure({ mode: "serial" });

const ORGANIZER_STATE = "e2e/.organizer-46.json";
const NO_SESSION = { storageState: { cookies: [], origins: [] } };
const SUFFIX = Date.now().toString(36);
const EVENT_NAME = `E2E46 Faktury ${SUFFIX}`;
const TICKET_NAME = "E2E46 Bilet konferencyjny";
const CRC = `crc-e2e46-${SUFFIX}`;
const BUYER = { first: "Iwona", last: "Fakturowa", email: `iwona.fakturowa.46.${SUFFIX}@e2e.test` };
const INVOICE_EMAIL = `ksiegowosc.46.${SUFFIX}@e2e.test`;
const COMPANY = "Fakturex Sp. z o.o.";
// Porzucona płatność z prośbą o fakturę (invoice_data zapisane przy zamówieniu oczekującym).
const ABANDONED_COMPANY = "Porzucex Sp. z o.o.";

type Fixture = { eventId: string; slug: string; organizationId: string; ticketId: string };
let fixture: Fixture | null = null;
let sessionId: string | null = null;

function at(daysFromNow: number, hour: number) {
  const d = new Date();
  d.setUTCDate(d.getUTCDate() + daysFromNow);
  d.setUTCHours(hour, 0, 0, 0);
  return d.toISOString();
}

/** Ten sam format co encryptSecret (src/lib/p24.ts): iv:tag:szyfrogram (hex), AES-256-GCM. */
function encrypt(plaintext: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", Buffer.from(E2E_P24_ENCRYPTION_KEY, "hex"), iv);
  const enc = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
  return `${iv.toString("hex")}:${cipher.getAuthTag().toString("hex")}:${enc.toString("hex")}`;
}

async function ensureFixture(): Promise<Fixture> {
  if (fixture) return fixture;
  const db = admin();
  const { data: org, error: orgErr } = await db.from("organizations").select("id").eq("slug", "e2e-org").single();
  if (orgErr || !org) throw new Error(`[46] organizacja E2E: ${orgErr?.message ?? "brak"}`);
  const slug = `e2e-46-faktury-${SUFFIX}`;
  const { data: ev, error } = await db
    .from("events")
    .insert({
      organization_id: org.id,
      slug,
      name: EVENT_NAME,
      status: "published",
      requires_approval: false,
      timezone: "Europe/Warsaw",
      starts_at: at(12, 8),
      ends_at: at(12, 16),
    })
    .select("id, slug")
    .single();
  if (error || !ev) throw new Error(`[46] wydarzenie: ${error?.message ?? "brak"}`);
  const { data: tt, error: ttErr } = await db
    .from("ticket_types")
    .insert({ event_id: ev.id, name: TICKET_NAME, price: 4999, quantity_total: 20, enabled: true, position: 0 })
    .select("id")
    .single();
  if (ttErr || !tt) throw new Error(`[46] typ biletu: ${ttErr?.message}`);
  const { error: cfgErr } = await db.from("organizer_payment_config").upsert(
    {
      organization_id: org.id,
      provider: "p24",
      pos_id: "46046",
      merchant_id: "46046",
      api_key_enc: encrypt("e2e-api-key"),
      crc_enc: encrypt(CRC),
      sandbox: true,
      enabled: true,
    },
    { onConflict: "organization_id,provider" },
  );
  if (cfgErr) throw new Error(`[46] konfiguracja płatności: ${cfgErr.message}`);
  fixture = { eventId: ev.id, slug: ev.slug, organizationId: org.id, ticketId: tt.id };
  return fixture;
}

test.afterAll(async () => {
  if (!fixture) return;
  await admin().from("organizer_payment_config").delete().eq("organization_id", fixture.organizationId);
});

/** Powiadomienie Przelewy24 o płatności z podpisem jak w computeNotifySign. */
function notification(sid: string, amount: number) {
  const fields = {
    merchantId: 46046,
    posId: 46046,
    sessionId: sid,
    amount,
    originAmount: amount,
    currency: "PLN",
    orderId: 4_604_601,
    methodId: 25,
    statement: "p24-E2E46",
  };
  const sign = createHash("sha384").update(JSON.stringify({ ...fields, crc: CRC })).digest("hex");
  return { ...fields, sign };
}

async function fillBuyer(page: Page) {
  await page.locator("#co-first").fill(BUYER.first);
  await page.locator("#co-last").fill(BUYER.last);
  await page.locator("#co-email").fill(BUYER.email);
  await page.locator("#co-gdpr").click();
}

test("logowanie organizatora (sesja dla panelu zamówień)", async ({ page }) => {
  const { organizerEmail } = state();
  await ensureFixture();
  await loginWithMagicLink(page, "/login", organizerEmail);
  await expect(page).toHaveURL(/\/admin/);
  await page.context().storageState({ path: ORGANIZER_STATE });
});

test("kupujący: bilet płatny z fakturą — walidacja NIP, dane zapisane na zamówieniu, przejście do bramki", async ({ browser }) => {
  const { eventId, slug, ticketId } = await ensureFixture();
  const ctx = await browser.newContext(NO_SESSION);
  const p = await ctx.newPage();
  await p.goto(`/e/${slug}/checkout?ticket=${ticketId}`);
  await expect(p.getByText("Kup bilet", { exact: true })).toBeVisible();
  await fillBuyer(p);

  // Pola faktury pojawiają się dopiero po zaznaczeniu; informacja, kto wystawia fakturę.
  await expect(p.locator("#co-inv-nip")).toHaveCount(0);
  await p.locator("#co-invoice").click();
  await expect(p.getByText(/Fakturę wystawi organizator \(E2E Organizator\)/)).toBeVisible();
  await p.locator("#co-inv-name").fill(COMPANY);
  await p.locator("#co-inv-nip").fill("123-456-32-19"); // zła cyfra kontrolna
  await p.locator("#co-inv-street").fill("ul. Rachunkowa 7/3");
  await p.locator("#co-inv-postal").fill("00-950");
  await p.locator("#co-inv-city").fill("Warszawa");
  await p.locator("#co-inv-email").fill(INVOICE_EMAIL);

  // Rodzaj nabywcy: natywne pola radio (strzałki), przełączenie nie kasuje wpisanego NIP-u.
  const companyRadio = p.getByRole("radio", { name: "Firma" });
  const personRadio = p.getByRole("radio", { name: "Osoba prywatna" });
  await expect(companyRadio).toBeChecked();
  await p.locator("label", { hasText: "Osoba prywatna" }).click();
  await expect(personRadio).toBeChecked();
  await expect(p.locator("#co-inv-nip")).toBeHidden();
  await personRadio.focus();
  await p.keyboard.press("ArrowLeft");
  await expect(companyRadio).toBeChecked();
  await expect(p.locator("#co-inv-nip")).toHaveValue("123-456-32-19");

  await p.getByRole("button", { name: /Przejd[zź] do p[lł]atno[sś]ci/ }).click();
  await expect(p.getByRole("alert").filter({ hasText: /Nieprawidłowy NIP/ })).toBeVisible();
  const db = admin();
  const { data: none } = await db.from("orders").select("id").eq("event_id", eventId);
  expect(none, "błędny NIP: bez zamówienia").toHaveLength(0);

  // Poprawny NIP z prefiksem PL i spacjami → przekierowanie do (atrapy) Przelewy24.
  await p.locator("#co-inv-nip").fill("PL 123 456 32 18");
  await p.getByRole("button", { name: /Przejd[zź] do p[lł]atno[sś]ci/ }).click();
  await expect(p).toHaveURL(/\/trnRequest\//);
  await expect(p.getByText("Atrapa Przelewy24 (E2E)")).toBeVisible();

  const { data: orders } = await db
    .from("orders")
    .select("id, status, total_amount, p24_session_id, invoice_data")
    .eq("event_id", eventId);
  expect(orders).toHaveLength(1);
  const [order] = orders!;
  expect(order).toMatchObject({ status: "pending", total_amount: 4999 });
  expect(order.invoice_data).toMatchObject({
    v: 1,
    type: "company",
    name: COMPANY,
    nip: "1234563218",
    street: "ul. Rachunkowa 7/3",
    postal_code: "00-950",
    city: "Warszawa",
    country: "Polska",
    email: INVOICE_EMAIL,
  });
  sessionId = order.p24_session_id as string;

  // Powiadomienie o płatności (dwa razy — P24 ponawia): zamówienie opłacone, bilet wydany.
  for (let i = 0; i < 2; i++) {
    const res = await p.request.post(`${APP_URL}/api/p24/webhook`, { data: notification(sessionId, 4999) });
    expect(res.status()).toBe(200);
    expect(await res.json()).toEqual({ responseCode: 0 });
  }
  const { data: paid } = await db.from("orders").select("status, paid_at").eq("id", order.id).single();
  expect(paid).toMatchObject({ status: "paid" });
  const { data: tickets } = await db.from("tickets").select("id").eq("order_id", order.id);
  expect(tickets).toHaveLength(1);

  // Strona po płatności (ta sama przeglądarka): kto wystawi fakturę i na jaki adres.
  await p.goto(`/e/${slug}/checkout/return?sessionId=${encodeURIComponent(sessionId)}`);
  await expect(p.getByText("Płatność potwierdzona!")).toBeVisible();
  const info = p.getByTestId("invoice-info");
  await expect(info).toContainText("Fakturę wystawi organizator E2E Organizator");
  await expect(info).toContainText(INVOICE_EMAIL);
  await ctx.close();
});

test("organizator dostaje jeden mail z danymi do faktury", async () => {
  const { organizerEmail } = state();
  const { eventId } = await ensureFixture();
  const mail = await waitForAppMail(organizerEmail, new RegExp(`Prośba o fakturę: ${EVENT_NAME}`));
  expect(mail.html).toContain(COMPANY);
  expect(mail.html).toContain("123-456-32-18");
  expect(mail.html).toContain("ul. Rachunkowa 7/3");
  expect(mail.html).toContain(INVOICE_EMAIL);
  expect(mail.html).toContain("49,99 PLN");
  expect(mail.html).toContain(TICKET_NAME);
  expect(mail.html).toContain(sessionId!);
  expect(mail.html).toContain("4604601");
  expect(mail.html).toContain(`/admin/events/${eventId}/tickets?tab=zamowienia`);
  // Ponowione powiadomienie P24 nie wysłało drugiego maila.
  await new Promise((r) => setTimeout(r, 2000));
  const all = (await appMails(organizerEmail)).filter((m) => m.subject === mail.subject);
  expect(all).toHaveLength(1);
});

test.describe("zalogowany organizator", () => {
  test.use({ storageState: ORGANIZER_STATE });

  test("panel: dane do faktury, „Do zafakturowania”, oznaczenie wystawionej i eksport CSV", async ({ page }) => {
    const { eventId } = await ensureFixture();
    // Porzucona płatność z prośbą o fakturę: bez danych nabywcy w panelu i w eksporcie CSV.
    const { error: abandonedErr } = await admin()
      .from("orders")
      .insert({
        event_id: eventId,
        buyer_name: "Porzucony Koszyk",
        buyer_first_name: "Porzucony",
        buyer_last_name: "Koszyk",
        buyer_email: `porzucony.46.${SUFFIX}@e2e.test`,
        status: "cancelled",
        total_amount: 4999,
        currency: "PLN",
        p24_session_id: `p24_e2e46_porzucone_${SUFFIX}`,
        invoice_data: {
          v: 1,
          type: "company",
          name: ABANDONED_COMPANY,
          nip: "5260250274",
          street: "ul. Porzucona 1",
          postal_code: "00-001",
          city: "Warszawa",
          country: "Polska",
          email: INVOICE_EMAIL,
          requested_at: new Date().toISOString(),
        },
      });
    expect(abandonedErr).toBeNull();
    await page.goto(`/admin/events/${eventId}/tickets?tab=zamowienia&filtr=faktury`);
    const toInvoice = page.getByRole("button", { name: /Do zafakturowania/ });
    await expect(toInvoice).toHaveAttribute("aria-pressed", "true");
    await expect(toInvoice).toContainText("1");

    const row = page.locator("li", { hasText: `${BUYER.first} ${BUYER.last}` });
    await expect(row.getByText("Faktura", { exact: true })).toBeVisible();
    await row.getByText("Dane do faktury").click();
    await expect(row.getByText(COMPANY)).toBeVisible();
    await expect(row.getByText("123-456-32-18")).toBeVisible();
    await expect(row.getByText(INVOICE_EMAIL)).toBeVisible();
    await expect(row.getByRole("button", { name: "Kopiuj NIP" })).toBeVisible();

    await row.getByRole("button", { name: /Oznacz: faktura wystawiona/ }).click();
    await expect(page.getByText("Oznaczono: faktura wystawiona.")).toBeVisible();
    await expect(toInvoice).toContainText("0");

    const db = admin();
    const { data: order } = await db
      .from("orders")
      .select("invoice_issued_at, invoice_issued_by")
      .eq("p24_session_id", sessionId!)
      .single();
    expect(order?.invoice_issued_at).toBeTruthy();
    const { data: org } = await db.from("organizations").select("owner_user_id").eq("slug", "e2e-org").single();
    expect(order?.invoice_issued_by).toBe(org?.owner_user_id);

    // Wszystkie zamówienia: oznaczenie widoczne przy zamówieniu.
    await page.getByRole("button", { name: /Wszystkie/ }).click();
    await expect(page.locator("li", { hasText: `${BUYER.first} ${BUYER.last}` }).getByText("Faktura wystawiona")).toBeVisible();
    // Porzucone zamówienie jest na liście, ale bez znacznika faktury i danych nabywcy.
    const abandoned = page.locator("li", { hasText: "Porzucony Koszyk" });
    await expect(abandoned).toBeVisible();
    await expect(abandoned.getByText(/Faktura/)).toHaveCount(0);
    await expect(page.getByText(ABANDONED_COMPANY)).toHaveCount(0);
    await expect(page.getByText("526-025-02-74")).toHaveCount(0);

    // Eksport CSV (sesja organizatora): wiersz zamówienia z danymi nabywcy i datą wystawienia.
    const res = await page.request.get(`/admin/events/${eventId}/tickets/faktury.csv`);
    expect(res.status()).toBe(200);
    expect(res.headers()["content-disposition"]).toContain("faktury-");
    const lines = (await res.text()).replace(/^\uFEFF/, "").split("\r\n");
    expect(lines[0]).toContain("NIP");
    expect(lines, "tylko opłacone zamówienie — bez porzuconego").toHaveLength(2);
    expect(lines.join("\n")).not.toContain(ABANDONED_COMPANY);
    // Pola z przecinkiem (kwota, daty) są w cudzysłowie — bez średników w danych wystarczy podział po „;”.
    const cells = lines[1].split(";").map((c) => c.replace(/^"(.*)"$/, "$1"));
    expect(cells).toEqual(
      expect.arrayContaining([sessionId!, "4604601", "opłacone", "49,99", "PLN", TICKET_NAME, "Firma", COMPANY, "123-456-32-18", INVOICE_EMAIL, BUYER.email]),
    );
    expect(cells[cells.length - 1], "data wystawienia faktury").not.toBe("");
  });

  test("eksport CSV bez sesji organizatora: 404", async ({ browser }) => {
    const { eventId } = await ensureFixture();
    const ctx = await browser.newContext(NO_SESSION);
    const res = await ctx.request.get(`${APP_URL}/admin/events/${eventId}/tickets/faktury.csv`, { maxRedirects: 0 });
    expect(res.status()).not.toBe(200);
    expect(await res.text()).not.toContain(COMPANY);
    await ctx.close();
  });
});

// Opcjonalna funkcja (atrapa GUS) na końcu pliku: w trybie serial jej porażka nie pomija testów faktur.
test("kupujący: „Pobierz dane z GUS” uzupełnia nazwę i adres, nieznany NIP — komunikat", async ({ browser }) => {
  const { slug, ticketId } = await ensureFixture();
  const ctx = await browser.newContext(NO_SESSION);
  const p = await ctx.newPage();
  await p.goto(`/e/${slug}/checkout?ticket=${ticketId}`);
  await p.locator("#co-invoice").click();
  await p.locator("#co-inv-country").fill("Niemcy");
  const gus = p.getByRole("button", { name: "Pobierz dane z GUS" });
  const status = p.locator("#co-inv-gus-status");

  // Firma z atrapy rejestru (encje XML w nazwie, adres z numerem lokalu); kraj wraca na Polskę.
  await p.locator("#co-inv-nip").fill("526-104-08-28");
  await gus.click();
  await expect(status).toHaveText("Uzupełniono dane z GUS — sprawdź je.");
  await expect(p.locator("#co-inv-name")).toHaveValue('TESTOWA SPÓŁKA "GUS" & S-KA SP. Z O.O.');
  await expect(p.locator("#co-inv-street")).toHaveValue("ul. Test-Krucza 208/3");
  await expect(p.locator("#co-inv-postal")).toHaveValue("00-925");
  await expect(p.locator("#co-inv-city")).toHaveValue("Warszawa");
  await expect(p.locator("#co-inv-country")).toHaveValue("Polska");
  // Pola można dalej poprawić ręcznie.
  await p.locator("#co-inv-street").fill("ul. Test-Krucza 208 lok. 3");
  await expect(p.locator("#co-inv-street")).toHaveValue("ul. Test-Krucza 208 lok. 3");

  // Zmiana NIP-u chowa komunikat dotyczący poprzedniego NIP-u.
  await p.locator("#co-inv-nip").fill("1234563218");
  await expect(status).toHaveText("");
  // NIP z poprawną sumą kontrolną, ale spoza rejestru → komunikat; dane poprzedniej firmy usunięte
  // (poza polami poprawionymi ręcznie), żeby nie trafiły na fakturę z innym NIP-em.
  await gus.click();
  await expect(status).toHaveText(
    "Nie znaleziono firmy o tym NIP-ie w rejestrze GUS. Usunięto dane pobrane dla poprzedniego NIP-u.",
  );
  await expect(p.locator("#co-inv-name")).toHaveValue("");
  await expect(p.locator("#co-inv-postal")).toHaveValue("");
  await expect(p.locator("#co-inv-city")).toHaveValue("");
  await expect(p.locator("#co-inv-street")).toHaveValue("ul. Test-Krucza 208 lok. 3");

  // Zła cyfra kontrolna → komunikat walidacji (bez zapytania do GUS).
  await p.locator("#co-inv-nip").fill("1234563219");
  await gus.click();
  await expect(status).toContainText("Nieprawidłowy NIP");
  await ctx.close();
});
