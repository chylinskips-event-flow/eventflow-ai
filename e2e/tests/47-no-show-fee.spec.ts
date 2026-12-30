import { expect, test, type Browser, type FrameLocator, type Page } from "@playwright/test";
import { admin, linksIn, loginWithMagicLink, state, waitForAppMail } from "../helpers";
import { APP_URL } from "../env";

// Opłata za nieobecność i dane do faktury przy zapisie na bezpłatne wydarzenie, od początku do końca:
// organizator włącza opłatę w ustawieniach, formularz osadzony na obcej stronie pokazuje warunki (krok 1)
// i zbiera dane do faktury (krok 2), mail ma warunki i link „Odwołaj rezerwację”, odwołanie działa z linku
// na nowym urządzeniu (samo otwarcie niczego nie odwołuje), można zapisać się ponownie, a po wydarzeniu
// organizator widzi listę „Nieobecni do obciążenia” i eksport CSV.
// Plik jest niezależny od innych: własne wydarzenie i logowanie.

test.describe.configure({ mode: "serial" });

test.use({
  storageState: { cookies: [], origins: [] },
  // Strona organizatora (127.0.0.1) osadza ramkę z localhost — jak w 37-embed-form.spec.ts.
  launchOptions: {
    ...(process.env.PW_CHROMIUM_PATH ? { executablePath: process.env.PW_CHROMIUM_PATH } : {}),
    args: ["--disable-features=LocalNetworkAccessChecks,PrivateNetworkAccessRespectPreflightResults,BlockInsecurePrivateNetworkRequests"],
  },
});

const ORGANIZER_STATE = "e2e/.organizer-47.json";
const HOST = "http://127.0.0.1:3100";
const RUN = Date.now().toString(36);
const EVENT_NAME = `E2E47 Bezpłatna ${RUN}`;
const SLUG = `e2e-47-nieobecnosc-${RUN}`;
const FEE = "250 zł netto + VAT";
const COMPANY = "Nieobecna Sp. z o.o.";

const IGA = { first: "Iga", last: `Zapisana${RUN}`, email: `iga.47.${RUN}@e2e.test` };
const JAN = { first: "Jan", last: `Obecny${RUN}`, email: `jan.47.${RUN}@e2e.test` };
const LENA = { first: "Lena", last: `Spozniona${RUN}`, email: `lena.47.${RUN}@e2e.test` };
const OLEK = { first: "Olek", last: `Czekajacy${RUN}`, email: `olek.47.${RUN}@e2e.test` };
const ZOSIA = { first: "Zosia", last: `Pozna${RUN}`, email: `zosia.47.${RUN}@e2e.test` };
const PIOTR = { first: "Piotr", last: `Popoludniu${RUN}`, email: `piotr.47.${RUN}@e2e.test` };
const GOSC = { first: "Gosia", last: `Importowana${RUN}`, email: `gosia.47.${RUN}@e2e.test` };
type Person = typeof IGA;

function at(daysFromNow: number, hour: number) {
  const d = new Date();
  d.setUTCDate(d.getUTCDate() + daysFromNow);
  d.setUTCHours(hour, 0, 0, 0);
  return d.toISOString();
}
const STARTS_AT = at(20, 8);
/** Ostatni dzień bezpłatnego odwołania (3 dni przed wydarzeniem), jak w treści warunków. */
const DEADLINE = new Intl.DateTimeFormat("pl-PL", {
  day: "numeric",
  month: "long",
  year: "numeric",
  timeZone: "Europe/Warsaw",
}).format(new Date(Date.parse(STARTS_AT) - 3 * 24 * 3600_000));

let eventId = "";
let cancelLink = "";

test.beforeAll(async () => {
  const db = admin();
  const { data: org, error: orgErr } = await db.from("organizations").select("id").eq("slug", "e2e-org").single();
  if (orgErr || !org) throw new Error(`[47] organizacja E2E: ${orgErr?.message ?? "brak"}`);
  const { data: ev, error } = await db
    .from("events")
    .insert({
      organization_id: org.id,
      slug: SLUG,
      name: EVENT_NAME,
      status: "published",
      registration_open: true,
      requires_approval: false,
      timezone: "Europe/Warsaw",
      starts_at: STARTS_AT,
      ends_at: at(20, 16),
    })
    .select("id, no_show_fee_net, free_cancel_days, registration_invoice")
    .single();
  if (error || !ev) throw new Error(`[47] wydarzenie: ${error?.message ?? "brak"}`);
  expect(ev, "domyślnie bez opłaty i bez danych do faktury").toMatchObject({
    no_show_fee_net: null,
    free_cancel_days: 3,
    registration_invoice: "off",
  });
  eventId = ev.id;
});

async function organizerPage(browser: Browser) {
  const ctx = await browser.newContext({ storageState: ORGANIZER_STATE });
  return { ctx, page: await ctx.newPage() };
}

async function registrations(email: string) {
  const { data, error } = await admin()
    .from("attendees")
    .select("id, status, cancelled_at, qr_code_token")
    .eq("event_id", eventId)
    .eq("email", email)
    .order("created_at", { ascending: true });
  if (error) throw new Error(error.message);
  return data ?? [];
}

async function storedTerms(attendeeId: string) {
  const { data, error } = await admin()
    .from("attendee_registration_terms")
    .select("fee_net, currency, free_cancel_until, terms_text, accepted_at, invoice_data, late_cancel, fee_waived_at, fee_invoiced_at")
    .eq("attendee_id", attendeeId)
    .single();
  if (error) throw new Error(error.message);
  return data!;
}

/** Strona organizatora z formularzem w kolumnie o podanej szerokości. */
async function openEmbed(page: Page, width: number) {
  const url = `${HOST}/zapisy-47-${width}`;
  await page.route(url, (route) =>
    route.fulfill({
      contentType: "text/html; charset=utf-8",
      body: `<!doctype html><html><head><meta charset="utf-8"></head><body style="margin:0"><div style="width:${width}px">
        <div data-eventro-event="${SLUG}"></div></div>
        <script src="${APP_URL}/embed.js" async></script></body></html>`,
    }),
  );
  await page.goto(url);
  const selector = `iframe[src^="${APP_URL}/embed/${SLUG}"]`;
  const frame = page.frameLocator(selector);
  await expect(frame.getByRole("heading", { name: "Krok 1 z 2: dane uczestnika" })).toBeVisible({ timeout: 20_000 });
  return { frame, iframe: page.locator(selector) };
}

async function fillAttendee(root: Page | FrameLocator, who: Person) {
  await root.locator("#first_name").fill(who.first);
  await root.locator("#last_name").fill(who.last);
  await root.locator("#email").fill(who.email);
  await root.locator("#gdpr_consent").click();
}

async function fillInvoice(root: Page | FrameLocator, nip: string) {
  await root.locator("#reg-inv-name").fill(COMPANY);
  await root.locator("#reg-inv-nip").fill(nip);
  await root.locator("#reg-inv-street").fill("ul. Pusta 7/3");
  await root.locator("#reg-inv-postal").fill("00-950");
  await root.locator("#reg-inv-city").fill("Warszawa");
}

/** Zapis z warunkami bez formularza (te same dane, które zapisuje akcja rejestracji). */
async function registerDirectly(who: Person, status: "approved" | "pending", freeCancelUntil: string): Promise<string> {
  const { data, error } = await admin().rpc("register_attendee_with_terms", {
    p_event_id: eventId,
    p_first_name: who.first,
    p_last_name: who.last,
    p_email: who.email,
    p_company: null,
    p_job_title: null,
    p_industry: null,
    p_interests: [],
    p_goal: null,
    p_marketing_consent: false,
    p_status: status,
    p_fee_net: 25_000,
    p_currency: "PLN",
    p_free_cancel_until: freeCancelUntil,
    p_terms_text: "Warunki testowe.\n\nAkceptuję.",
    p_invoice_data: null,
  });
  if (error) throw new Error(`[47] zapis ${who.first}: ${error.message}`);
  return (data as { id: string }).id;
}

async function cancelDirectly(attendeeId: string) {
  const { data, error } = await admin().rpc("cancel_attendee_registration", { p_attendee_id: attendeeId, p_event_id: eventId });
  if (error) throw new Error(`[47] odwołanie: ${error.message}`);
  return data as { result: string; late: boolean };
}

test("organizator włącza opłatę i obowiązkowe dane do faktury; podgląd pokazuje treść dla uczestników", async ({ page }) => {
  test.setTimeout(120_000);
  await loginWithMagicLink(page, "/login", state().organizerEmail);
  await expect(page).toHaveURL(/\/admin/);
  await page.context().storageState({ path: ORGANIZER_STATE });

  await page.goto(`/admin/events/${eventId}/settings?tab=ogolne`);
  await expect(page.getByRole("heading", { name: "Opłata za nieobecność i dane do faktury" })).toBeVisible();
  await expect(page.locator("#no_show_fee_net")).toHaveCount(0);
  await page.locator("#no_show_fee_enabled").click();
  await page.locator("#no_show_fee_net").fill("250");
  await expect(page.locator("#free_cancel_days")).toHaveValue("3");
  await expect(page.getByText(`odwołaj rezerwację do ${DEADLINE} (włącznie)`)).toBeVisible();
  await expect(page.getByText(`akceptuję opłatę ${FEE}`)).toBeVisible();
  await page.locator("#registration_invoice").click();
  await page.getByRole("option", { name: "Obowiązkowe" }).click();

  await page.getByRole("button", { name: "Zapisz zmiany" }).click();
  await expect(page.getByText("Zapisano zmiany.")).toBeVisible();
  const { data: saved } = await admin()
    .from("events")
    .select("no_show_fee_net, free_cancel_days, registration_invoice")
    .eq("id", eventId)
    .single();
  expect(saved).toEqual({ no_show_fee_net: 25_000, free_cancel_days: 3, registration_invoice: "required" });
});

for (const width of [550, 360]) {
  test(`formularz w ramce ${width} px: informacja o opłacie nad pierwszym polem, krok 1 mieści się w ramce`, async ({ page }) => {
    const { frame, iframe } = await openEmbed(page, width);
    const notice = frame.getByRole("region", { name: `Ważne: opłata za nieobecność ${FEE}` });
    await expect(notice).toBeVisible();
    await expect(notice).toContainText("Udział w wydarzeniu jest bezpłatny.");
    await expect(notice).toContainText(`odwołaj rezerwację do ${DEADLINE} (włącznie)`);
    await expect(notice).toContainText(`zostaną obciążone opłatą ${FEE}`);
    await expect(frame.locator("#no_show_terms")).not.toBeChecked();
    // Dane do faktury dopiero w kroku 2.
    await expect(frame.locator("#reg-inv-name")).toBeHidden();

    const noticeBox = (await notice.boundingBox())!;
    const firstField = (await frame.locator("#first_name").boundingBox())!;
    expect(noticeBox.y + noticeBox.height).toBeLessThanOrEqual(firstField.y);

    // Ramka dopasowana do treści: przycisk „Dalej” widoczny bez przewijania w ramce, nic nie wystaje w bok.
    const next = frame.getByRole("button", { name: "Dalej", exact: true });
    await expect
      .poll(async () => {
        const outer = (await iframe.boundingBox())!;
        const button = (await next.boundingBox())!;
        return button.y + button.height <= outer.y + outer.height;
      })
      .toBe(true);
    const overflow = await frame.locator("html").evaluate((el) => el.scrollWidth - el.clientWidth);
    expect(overflow, "bez przewijania w bok").toBeLessThanOrEqual(0);
  });
}

test("bez akceptacji opłaty nie da się zapisać — ani w przeglądarce, ani na serwerze", async ({ page }) => {
  const { frame } = await openEmbed(page, 550);
  await fillAttendee(frame, IGA);
  const form = frame.locator("form");
  expect(await form.evaluate((el) => (el as HTMLFormElement).checkValidity())).toBe(false);
  await frame.getByRole("button", { name: "Dalej", exact: true }).click();
  await expect(frame.getByRole("heading", { name: "Krok 1 z 2: dane uczestnika" })).toBeVisible();

  // Z pominięciem walidacji przeglądarki: serwer odrzuca i wraca do kroku 1.
  await form.evaluate((el) => {
    (el as HTMLFormElement).noValidate = true;
  });
  await frame.getByRole("button", { name: "Dalej", exact: true }).click();
  await fillInvoice(frame, "1234563218");
  await frame.getByRole("button", { name: "Zarejestruj się", exact: true }).click();
  await expect(frame.getByRole("alert").filter({ hasText: "Zaakceptuj warunki dotyczące opłaty za nieobecność" })).toBeVisible();
  await expect(frame.getByRole("heading", { name: "Krok 1 z 2: dane uczestnika" })).toBeVisible();
  expect(await registrations(IGA.email)).toHaveLength(0);
});

test("zapis w ramce: krok 2 wymaga danych do faktury, warunki i dane trafiają do bazy", async ({ page }) => {
  test.setTimeout(120_000);
  const { frame } = await openEmbed(page, 550);
  await fillAttendee(frame, IGA);
  await frame.getByRole("button", { name: "Dodaj więcej informacji (opcjonalnie)" }).click();
  await frame.locator("#company").fill("Firma Igi");
  await frame.locator("#no_show_terms").click();
  await frame.getByRole("button", { name: "Dalej", exact: true }).click();

  const step2 = frame.getByRole("heading", { name: "Krok 2 z 2: dane do ewentualnej faktury" });
  await expect(step2).toBeVisible();
  await expect(step2).toBeFocused();
  await expect(frame.locator("#first_name")).toBeHidden();
  await expect(frame.getByText("Zbieramy je na wypadek opłaty za nieobecność.")).toBeVisible();
  // Obowiązek widoczny przy przycisku wysyłki; nazwa firmy z kroku 1 podpowiedziana.
  await expect(frame.getByText(`Opłata za nieobecność: ${FEE}.`)).toBeVisible();
  await expect(frame.locator("#reg-inv-name")).toHaveValue("Firma Igi");

  // Puste dane do faktury: przeglądarka nie wysyła formularza.
  const submit = frame.getByRole("button", { name: "Zarejestruj się", exact: true });
  expect(await frame.locator("form").evaluate((el) => (el as HTMLFormElement).checkValidity())).toBe(false);
  await submit.click();
  await expect(step2).toBeVisible();

  // Zły NIP: komunikat serwera w kroku 2, bez zapisu.
  await fillInvoice(frame, "1234563219");
  await submit.click();
  await expect(frame.getByRole("alert").filter({ hasText: /Nieprawidłowy NIP/ })).toBeVisible();
  await expect(step2).toBeVisible();
  expect(await registrations(IGA.email)).toHaveLength(0);

  // „Wstecz” i ponownie „Dalej” nie kasują danych.
  await frame.getByRole("button", { name: "Wstecz", exact: true }).click();
  await expect(frame.locator("#first_name")).toHaveValue(IGA.first);
  await expect(frame.locator("#no_show_terms")).toBeChecked();
  await frame.getByRole("button", { name: "Dalej", exact: true }).click();
  await expect(frame.locator("#reg-inv-name")).toHaveValue(COMPANY);
  await frame.locator("#reg-inv-nip").fill("123-456-32-18");
  await submit.click();

  await expect(frame.getByRole("heading", { name: `Gotowe, ${IGA.first}!` })).toBeVisible({ timeout: 20_000 });
  await expect(frame.getByText(`Rezerwację możesz bezpłatnie odwołać do ${DEADLINE} (włącznie).`)).toBeVisible();

  const rows = await registrations(IGA.email);
  expect(rows).toHaveLength(1);
  expect(rows[0]).toMatchObject({ status: "approved", cancelled_at: null });
  const terms = await storedTerms(rows[0].id);
  expect(terms).toMatchObject({ fee_net: 25_000, currency: "PLN", late_cancel: false, fee_waived_at: null, fee_invoiced_at: null });
  expect(terms.accepted_at).toBeTruthy();
  expect(terms.terms_text).toContain(`odwołaj rezerwację do ${DEADLINE} (włącznie)`);
  expect(terms.terms_text).toContain(`akceptuję opłatę ${FEE}`);
  // Termin: ostatnia chwila dnia w strefie wydarzenia.
  const localUntil = new Intl.DateTimeFormat("pl-PL", { timeZone: "Europe/Warsaw", hour: "2-digit", minute: "2-digit" }).format(
    new Date(terms.free_cancel_until as string),
  );
  expect(localUntil).toBe("23:59");
  // Bez osobnego adresu faktura idzie na e-mail uczestnika.
  expect(terms.invoice_data).toMatchObject({
    type: "company",
    name: COMPANY,
    nip: "1234563218",
    street: "ul. Pusta 7/3",
    postal_code: "00-950",
    city: "Warszawa",
    email: IGA.email,
  });
});

test("mail z biletem zawiera warunki i link do odwołania rezerwacji", async () => {
  const mail = await waitForAppMail(IGA.email, /Potwierdzenie rejestracji/);
  expect(mail.html).toContain(`odwołaj rezerwację do ${DEADLINE} (włącznie)`);
  expect(mail.html).toContain(`zostaną obciążone opłatą ${FEE}`);
  const [{ qr_code_token: token }] = await registrations(IGA.email);
  const link = linksIn(mail.html).find((l) => l.includes("next=odwolaj"));
  expect(link, "link „Odwołaj rezerwację” w mailu").toBeTruthy();
  expect(link).toContain(`${SLUG}/a/${token}`);
  cancelLink = link!;
});

test("odwołanie z linku na nowym urządzeniu: samo otwarcie nic nie zmienia, potwierdzenie odwołuje; potem ponowny zapis", async ({
  browser,
}) => {
  test.setTimeout(150_000);
  const [before] = await registrations(IGA.email);

  // Skaner poczty: samo pobranie adresu z przekierowaniami.
  const scanner = await browser.newContext({ storageState: { cookies: [], origins: [] } });
  expect((await scanner.request.get(cancelLink)).status()).toBe(200);
  await scanner.close();
  expect((await registrations(IGA.email))[0]).toMatchObject({ status: "approved", cancelled_at: null });

  const ctx = await browser.newContext({ storageState: { cookies: [], origins: [] } });
  const p = await ctx.newPage();
  await p.goto(cancelLink);
  await expect(p).toHaveURL(/\/odwolaj$/);
  expect(p.url(), "token nie zostaje w adresie").not.toContain(before.qr_code_token);
  await expect(p.getByText(`${IGA.first} ${IGA.last}`)).toBeVisible();
  await expect(p.getByText("Warunki zaakceptowane przy zapisie")).toBeVisible();
  await expect(p.getByText("Odwołanie jest bezpłatne")).toBeVisible();
  expect((await registrations(IGA.email))[0]).toMatchObject({ status: "approved", cancelled_at: null });

  await p.getByRole("button", { name: "Odwołaj rezerwację", exact: true }).click();
  await expect(p.getByRole("heading", { name: "Udział odwołany" })).toBeVisible();
  await expect(p.getByText("Rezerwacja została odwołana w terminie.")).toBeVisible();
  const [after] = await registrations(IGA.email);
  expect(after.status).toBe("rejected");
  expect(after.cancelled_at).toBeTruthy();
  // Odwołanie bez opłaty: dane do faktury nie są już potrzebne.
  expect(await storedTerms(after.id)).toMatchObject({ late_cancel: false, invoice_data: null });

  const mail = await waitForAppMail(IGA.email, /Rezerwacja odwołana/);
  expect(mail.html).toContain("Rezerwacja została odwołana w terminie.");

  // Zwykły link z biletu: informacja o odwołaniu, nie o odrzuceniu.
  const old = await (await browser.newContext({ storageState: { cookies: [], origins: [] } })).newPage();
  await old.goto(cancelLink.replace(/\?.*$/, ""));
  await expect(old.getByRole("heading", { name: "Udział odwołany" })).toBeVisible();
  await old.context().close();

  // Lista organizatora: „Odwołany”, nie „Odrzucony”.
  const { ctx: orgCtx, page: org } = await organizerPage(browser);
  await org.goto(`/admin/events/${eventId}/attendees`);
  const row = org.locator("li", { hasText: IGA.email });
  await expect(row.getByText(/^Odwołany \d/)).toBeVisible();
  await expect(row.getByText(/po terminie/)).toHaveCount(0);
  await expect(row.getByText("Odrzucony")).toHaveCount(0);
  await orgCtx.close();

  // Ponowny zapis tym samym adresem, na stronie rejestracji (jeden formularz bez kroków).
  await p.getByRole("link", { name: "Zapisz się ponownie" }).click();
  await expect(p).toHaveURL(/\/register$/);
  await fillAttendee(p, IGA);
  await fillInvoice(p, "1234563218");
  await p.locator("#no_show_terms").click();
  await p.getByRole("button", { name: "Zarejestruj się", exact: true }).click();
  await expect(p).toHaveURL(/\/welcome/, { timeout: 20_000 });
  await expect(p.getByText(`Rezerwację możesz bezpłatnie odwołać do ${DEADLINE} (włącznie).`)).toBeVisible();
  await expect(p.getByRole("link", { name: "Odwołaj rezerwację" })).toHaveAttribute("href", /\/odwolaj$/);
  const again = await registrations(IGA.email);
  expect(again.map((r) => r.status)).toEqual(["rejected", "approved"]);
  expect((await storedTerms(again[1].id)).fee_net).toBe(25_000);
  await ctx.close();
});

test("odwołanie po terminie: opłata tylko dla zatwierdzonych, drugie odwołanie nic nie zmienia", async ({ browser }) => {
  // Jan: był na wydarzeniu. Lena: odwołuje po terminie. Olek: nigdy nie został zatwierdzony. Gosia: import bez warunków.
  // Zosia: zapisana przed terminem, zatwierdzona po nim. Piotr: czeka, zatwierdzony dopiero po wydarzeniu.
  const past = at(-1, 8);
  const janId = await registerDirectly(JAN, "approved", at(17, 21));
  const lenaId = await registerDirectly(LENA, "approved", past);
  const olekId = await registerDirectly(OLEK, "pending", past);
  const zosiaId = await registerDirectly(ZOSIA, "pending", past);
  await registerDirectly(PIOTR, "pending", at(17, 21));
  const db = admin();
  const { error: backdateErr } = await db
    .from("attendee_registration_terms")
    .update({ accepted_at: at(-10, 8) })
    .eq("attendee_id", zosiaId);
  expect(backdateErr).toBeNull();
  await db.from("attendees").update({ status: "approved" }).eq("id", zosiaId);
  const { error: guestErr } = await db.from("attendees").insert({
    event_id: eventId,
    first_name: GOSC.first,
    last_name: GOSC.last,
    email: GOSC.email,
    status: "approved",
    imported_at: new Date().toISOString(),
  });
  expect(guestErr).toBeNull();
  const { data: guest } = await db.from("attendees").select("id").eq("event_id", eventId).eq("email", GOSC.email).single();

  expect(await cancelDirectly(lenaId)).toEqual({ result: "cancelled", late: true });
  expect(await cancelDirectly(lenaId)).toEqual({ result: "already_cancelled", late: true });
  expect(await cancelDirectly(olekId)).toEqual({ result: "cancelled", late: false });
  expect(await cancelDirectly(zosiaId)).toEqual({ result: "cancelled", late: false });
  expect(await cancelDirectly(guest!.id)).toEqual({ result: "not_allowed", late: false });

  const { error: checkInErr } = await db.from("attendees").update({ checked_in_at: new Date().toISOString() }).eq("id", janId);
  expect(checkInErr).toBeNull();
  expect(await cancelDirectly(janId)).toEqual({ result: "checked_in", late: false });

  const { ctx, page } = await organizerPage(browser);
  await page.goto(`/admin/events/${eventId}/attendees`);
  // Lista otwiera się na oczekujących (czeka Piotr).
  await page.getByText(/^Odrzuceni i odwołani/).click();
  await expect(page.locator("li", { hasText: LENA.email }).getByText(/^Odwołany .* · po terminie$/)).toBeVisible();

  // Przed końcem wydarzenia nie ma kogo obciążać.
  await page.getByRole("link", { name: "Nieobecni do obciążenia" }).click();
  await expect(page.getByText("Lista pojawi się po zakończeniu wydarzenia.")).toBeVisible();
  expect((await page.request.get(`/admin/events/${eventId}/attendees/nieobecni.csv`)).status()).toBe(409);
  await ctx.close();
});

test("po wydarzeniu: lista nieobecnych, CSV, zwolnienie z opłaty i oznaczenie faktury", async ({ browser }) => {
  test.setTimeout(120_000);
  const db = admin();
  // Zakończone w panelu przed czasem: nadal nikogo nie można obciążyć.
  await db.from("events").update({ status: "completed" }).eq("id", eventId);
  const early = await organizerPage(browser);
  expect((await early.page.request.get(`/admin/events/${eventId}/attendees/nieobecni.csv`)).status()).toBe(409);
  await early.ctx.close();
  const { error } = await db.from("events").update({ starts_at: at(-2, 8), ends_at: at(-2, 16) }).eq("id", eventId);
  expect(error).toBeNull();
  // Wydarzenie cofnięte w czasie, więc zapisy też (zapis albo zatwierdzenie po wydarzeniu nie daje opłaty).
  const { error: backdateErr } = await db
    .from("attendee_registration_terms")
    .update({ accepted_at: at(-10, 8), approved_at: at(-10, 8), free_cancel_until: at(-5, 21) })
    .eq("event_id", eventId);
  expect(backdateErr).toBeNull();
  const { error: approveErr } = await db.from("attendees").update({ status: "approved" }).eq("event_id", eventId).eq("email", PIOTR.email);
  expect(approveErr).toBeNull();
  const iga = (await registrations(IGA.email)).find((r) => r.status === "approved")!;
  const [lena] = await registrations(LENA.email);

  const { ctx, page } = await organizerPage(browser);
  const csvLines = async () => {
    const res = await page.request.get(`/admin/events/${eventId}/attendees/nieobecni.csv`);
    expect(res.status()).toBe(200);
    expect(res.headers()["cache-control"]).toContain("no-store");
    return (await res.text()).replace(/^\uFEFF/, "").split("\r\n");
  };

  await page.goto(`/admin/events/${eventId}/attendees/nieobecni`);
  await expect(page.getByRole("heading", { name: "Nieobecni do obciążenia" })).toBeVisible();
  const igaRow = page.locator("li", { hasText: IGA.email });
  const lenaRow = page.locator("li", { hasText: LENA.email });
  await expect(igaRow).toHaveCount(1);
  await expect(igaRow.getByText("Nie przyszedł(-a)")).toBeVisible();
  await expect(igaRow.getByText(FEE, { exact: true })).toBeVisible();
  await expect(lenaRow.getByText(/Odwołanie po terminie/)).toBeVisible();
  for (const who of [JAN, OLEK, GOSC, ZOSIA, PIOTR]) await expect(page.locator("li", { hasText: who.email })).toHaveCount(0);

  await igaRow.getByText("Dane do faktury i warunki").click();
  await expect(igaRow.getByText(COMPANY)).toBeVisible();
  await expect(igaRow.getByText("123-456-32-18")).toBeVisible();
  await expect(igaRow.getByText(`akceptuję opłatę ${FEE}`)).toBeVisible();

  let lines = await csvLines();
  expect(lines, "nagłówek, Iga i Lena").toHaveLength(3);
  const igaLine = lines.find((l) => l.includes(IGA.email))!;
  for (const cell of [COMPANY, "123-456-32-18", "250,00", "PLN", "do obciążenia"]) expect(igaLine).toContain(cell);
  for (const who of [JAN, OLEK, GOSC, ZOSIA, PIOTR]) expect(lines.join("\n")).not.toContain(who.email);

  // Zwolnienie z opłaty: znika z eksportu, da się cofnąć.
  await lenaRow.getByRole("button", { name: "Zwolnij z opłaty" }).click();
  await expect(page.getByText("Zwolniono z opłaty.")).toBeVisible();
  await expect(lenaRow.getByRole("button", { name: "Cofnij zwolnienie" })).toBeVisible();
  expect((await storedTerms(lena.id)).fee_waived_at).toBeTruthy();
  lines = await csvLines();
  expect(lines).toHaveLength(2);
  expect(lines.join("\n")).not.toContain(LENA.email);
  await lenaRow.getByRole("button", { name: "Cofnij zwolnienie" }).click();
  await expect(lenaRow.getByRole("button", { name: "Zwolnij z opłaty" })).toBeVisible();
  expect((await storedTerms(lena.id)).fee_waived_at).toBeNull();

  await igaRow.getByRole("button", { name: "Faktura wystawiona" }).click();
  await expect(igaRow.getByRole("button", { name: "Cofnij oznaczenie" })).toBeVisible();
  expect((await storedTerms(iga.id)).fee_invoiced_at).toBeTruthy();
  await ctx.close();

  // Bez sesji organizatora: brak pliku i danych.
  const stranger = await browser.newContext({ storageState: { cookies: [], origins: [] } });
  const res = await stranger.request.get(`${APP_URL}/admin/events/${eventId}/attendees/nieobecni.csv`, { maxRedirects: 0 });
  expect(res.status()).not.toBe(200);
  expect(await res.text()).not.toContain(COMPANY);
  await stranger.close();
});
