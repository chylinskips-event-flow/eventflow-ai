import { expect, test, type Browser, type Page } from "@playwright/test";
import { admin, anon, latestAuthLink, loginWithMagicLink, waitForAppMail } from "../helpers";

// Zespół organizacji: właściciel zaprasza organizatora i recepcję, zaproszenie z maila przyjmuje się
// po zalogowaniu linkiem, role ograniczają panel (recepcja tylko recepcja; plan i zespół tylko właściciel),
// zmiana roli, usunięcie z zespołu i anulowane zaproszenie.

const NO_SESSION = { storageState: { cookies: [], origins: [] } };
test.use(NO_SESSION);
test.describe.configure({ mode: "serial" });

const RUN = Date.now().toString(36);
const OWNER = `wlasciciel.${RUN}.33@e2e.test`;
const ORGANIZER = `organizatorka.${RUN}.33@e2e.test`;
const RECEPTION = `recepcja.${RUN}.33@e2e.test`;
const LATE = `spozniony.${RUN}.33@e2e.test`;
const ctx = { eventId: "", eventName: `E2E Zespół ${RUN}`, organizer: null as Page | null, reception: null as Page | null };

async function invite(owner: Page, email: string, role: "Organizator" | "Recepcja") {
  await owner.goto("/admin/zespol");
  await owner.getByLabel("E-mail").fill(email);
  await owner.getByRole("radio", { name: new RegExp(`^${role}`) }).check();
  await owner.getByRole("button", { name: "Wyślij zaproszenie" }).click();
  await expect(owner.getByText(`Zaproszenie wysłane na ${email}.`)).toBeVisible();
  const mail = await waitForAppMail(email, /Zaproszenie do zespołu/);
  const link = [...mail.html.matchAll(/href="([^"]*\/zaproszenie\/[^"]+)"/g)].map((m) => m[1].replace(/&amp;/g, "&"))[0];
  expect(link, "link zaproszenia w mailu").toBeTruthy();
  return link;
}

async function accept(browser: Browser, link: string, email: string): Promise<Page> {
  const context = await browser.newContext(NO_SESSION);
  const page = await context.newPage();
  await page.goto(link);
  await expect(page.getByRole("heading", { name: "Zaproszenie do zespołu" })).toBeVisible();
  const sent = new Date(Date.now() - 1000);
  await page.getByRole("button", { name: "Wyślij link logowania" }).click();
  await expect(page.getByText(/Link wysłany\. Sprawdź skrzynkę/)).toBeVisible();
  await page.goto(await latestAuthLink(email, sent));
  await expect(page.getByRole("heading", { name: "Dołącz do zespołu" })).toBeVisible();
  await page.getByRole("button", { name: "Dołącz do zespołu" }).click();
  await expect(page).toHaveURL(/\/admin\/?$/);
  return page;
}

test("właściciel zaprasza, organizator i recepcja dołączają z ograniczeniami ról", async ({ browser }) => {
  test.setTimeout(180_000);
  const db = admin();
  const { data: created, error } = await db.auth.admin.createUser({ email: OWNER, email_confirm: true });
  if (error) throw new Error(error.message);
  const { data: org, error: orgError } = await db
    .from("organizations")
    .insert({ name: `Zespół ${RUN}`, slug: `e2e-zespol-${RUN}`, owner_user_id: created.user!.id, billing_email: OWNER })
    .select("id")
    .single();
  if (orgError) throw new Error(orgError.message);
  const { data: ev, error: evError } = await db
    .from("events")
    .insert({ organization_id: org.id, name: ctx.eventName, slug: `e2e-zespol-${RUN}`, status: "draft", timezone: "Europe/Warsaw", starts_at: "2027-03-10T09:00:00Z", ends_at: "2027-03-10T17:00:00Z" })
    .select("id")
    .single();
  if (evError) throw new Error(evError.message);
  ctx.eventId = ev.id;

  const ownerCtx = await browser.newContext(NO_SESSION);
  const owner = await ownerCtx.newPage();
  await loginWithMagicLink(owner, "/login", OWNER);
  await expect(owner).toHaveURL(/\/admin\/?$/);
  await owner.getByRole("link", { name: "Zespół", exact: true }).click();
  await expect(owner.getByRole("heading", { name: "Zespół", exact: true })).toBeVisible();
  await expect(owner.getByText("Osoby w zespole (1)")).toBeVisible();

  // Własny adres i zły e-mail — czytelne błędy.
  await owner.getByLabel("E-mail").fill(OWNER);
  await owner.getByRole("button", { name: "Wyślij zaproszenie" }).click();
  await expect(owner.getByRole("alert").filter({ hasText: "To Twój adres" })).toBeVisible();

  // Organizator: pełny panel wydarzeń, bez planu, API i zespołu.
  const organizerLink = await invite(owner, ORGANIZER, "Organizator");
  const organizer = await accept(browser, organizerLink, ORGANIZER);
  await expect(organizer.getByText(ctx.eventName)).toBeVisible();
  await expect(organizer.getByRole("link", { name: "Nowe wydarzenie" })).toBeVisible();
  await expect(organizer.getByRole("link", { name: "Zespół", exact: true })).toHaveCount(0);
  await expect(organizer.getByRole("link", { name: "Pakiety" })).toHaveCount(0);
  await organizer.getByRole("link", { name: ctx.eventName }).click();
  await expect(organizer).toHaveURL(new RegExp(`/admin/events/${ctx.eventId}$`));
  await organizer.goto(`/admin/events/${ctx.eventId}/attendees`);
  await expect(organizer.getByRole("heading", { name: "Uczestnicy" }).first()).toBeVisible();
  for (const path of ["/admin/billing", "/admin/zespol", "/admin/api"]) {
    await organizer.goto(path);
    await expect(organizer, path).toHaveURL(/\/admin\/?$/);
  }
  ctx.organizer = organizer;

  // Recepcja: lista wydarzeń prowadzi do recepcji, reszta panelu niedostępna.
  const receptionLink = await invite(owner, RECEPTION, "Recepcja");
  const reception = await accept(browser, receptionLink, RECEPTION);
  await expect(reception.getByRole("link", { name: "Nowe wydarzenie" })).toHaveCount(0);
  await reception.getByRole("link", { name: ctx.eventName }).click();
  await expect(reception).toHaveURL(new RegExp(`/admin/events/${ctx.eventId}/reception$`));
  await expect(reception.getByRole("heading", { name: "Recepcja" })).toBeVisible();
  const menu = reception.getByRole("navigation", { name: "Menu wydarzenia" }).first();
  await expect(menu.getByRole("link", { name: "Recepcja" })).toBeVisible();
  await expect(menu.getByRole("link", { name: "Uczestnicy" })).toHaveCount(0);
  for (const path of [`/admin/events/${ctx.eventId}`, `/admin/events/${ctx.eventId}/attendees`, "/admin/events/new", "/admin/billing"]) {
    await reception.goto(path);
    await expect(reception, path).toHaveURL(/\/admin\/?$/);
  }
  ctx.reception = reception;

  // Lista zespołu u właściciela.
  await owner.goto("/admin/zespol");
  await expect(owner.getByText("Osoby w zespole (3)")).toBeVisible();
  await expect(owner.getByText(ORGANIZER, { exact: true })).toBeVisible();
  await expect(owner.getByText(RECEPTION, { exact: true })).toBeVisible();

  // Zmiana roli: recepcja → organizator, od razu pełny dostęp do wydarzenia.
  await owner.getByLabel(`Rola: ${RECEPTION}`).selectOption("organizer");
  await expect(owner.getByText("Nowa rola: Organizator.")).toBeVisible();
  await reception.goto(`/admin/events/${ctx.eventId}/attendees`);
  await expect(reception).toHaveURL(new RegExp(`/admin/events/${ctx.eventId}/attendees$`));

  // Usunięcie z zespołu odcina dostęp przy następnym żądaniu.
  await owner.getByRole("button", { name: `Usuń z zespołu: ${ORGANIZER}` }).click();
  await owner.getByRole("alertdialog").getByRole("button", { name: "Usuń z zespołu" }).click();
  await expect(owner.getByText("Osoba usunięta z zespołu.")).toBeVisible();
  await organizer.goto(`/admin/events/${ctx.eventId}`);
  await expect(organizer).toHaveURL(/\/onboarding/);

  // Anulowane zaproszenie: link przestaje działać.
  const lateLink = await invite(owner, LATE, "Organizator");
  await owner.goto("/admin/zespol");
  await owner.getByRole("button", { name: `Anuluj zaproszenie: ${LATE}` }).click();
  await expect(owner.getByText("Zaproszenie anulowane. Link przestał działać.")).toBeVisible();
  const anon = await (await browser.newContext(NO_SESSION)).newPage();
  await anon.goto(lateLink);
  await expect(anon.getByRole("heading", { name: "Zaproszenie nieaktualne" })).toBeVisible();

  // Właściciel innej organizacji nie dołączy (jedna organizacja na konto).
  const otherLink = await invite(owner, OWNER.replace("wlasciciel", "drugi"), "Recepcja");
  const { data: other } = await db.auth.admin.createUser({ email: OWNER.replace("wlasciciel", "drugi"), email_confirm: true });
  await db.from("organizations").insert({ name: "Inna", slug: `e2e-inna-${RUN}`, owner_user_id: other.user!.id, billing_email: "x@e2e.test" });
  const otherCtx = await browser.newContext(NO_SESSION);
  const otherPage = await otherCtx.newPage();
  await loginWithMagicLink(otherPage, "/login", OWNER.replace("wlasciciel", "drugi"));
  await expect(otherPage).toHaveURL(/\/admin\/?$/);
  await otherPage.goto(otherLink);
  await otherPage.getByRole("button", { name: "Dołącz do zespołu" }).click();
  await expect(otherPage.getByRole("alert").filter({ hasText: "należy już do organizacji" })).toBeVisible();
});

test("dostęp do wybranych wydarzeń: panel i baza (RLS) tylko dla nich", async ({ browser }) => {
  test.setTimeout(180_000);
  const db = admin();
  const owner = `wlasciciel2.${RUN}.33@e2e.test`;
  const member = `wybrane.${RUN}.33@e2e.test`;
  const { data: created } = await db.auth.admin.createUser({ email: owner, email_confirm: true });
  const { data: org } = await db
    .from("organizations")
    .insert({ name: `Zakres ${RUN}`, slug: `e2e-zakres-${RUN}`, owner_user_id: created.user!.id, billing_email: owner })
    .select("id")
    .single();
  const mkEvent = async (name: string, slug: string) =>
    (
      await db
        .from("events")
        .insert({ organization_id: org!.id, name, slug, status: "draft", timezone: "Europe/Warsaw", starts_at: "2027-03-10T09:00:00Z", ends_at: "2027-03-10T17:00:00Z" })
        .select("id")
        .single()
    ).data!.id as string;
  const allowedName = `Dozwolone ${RUN}`;
  const otherName = `Inne ${RUN}`;
  const allowed = await mkEvent(allowedName, `e2e-dozwolone-${RUN}`);
  const other = await mkEvent(otherName, `e2e-inne-${RUN}`);

  // Zaproszenie z wybranym jednym wydarzeniem.
  const ownerPage = await (await browser.newContext(NO_SESSION)).newPage();
  await loginWithMagicLink(ownerPage, "/login", owner);
  await expect(ownerPage).toHaveURL(/\/admin\/?$/);
  await ownerPage.goto("/admin/zespol");
  await ownerPage.getByLabel("E-mail").fill(member);
  await ownerPage.getByRole("radio", { name: /^Wybrane wydarzenia/ }).check();
  await ownerPage.getByRole("button", { name: "Wyślij zaproszenie" }).click();
  await expect(ownerPage.getByRole("alert").filter({ hasText: "Zaznacz co najmniej jedno wydarzenie" })).toBeVisible();
  await ownerPage.getByLabel(allowedName).check();
  await ownerPage.getByRole("button", { name: "Wyślij zaproszenie" }).click();
  await expect(ownerPage.getByText(`Zaproszenie wysłane na ${member}.`)).toBeVisible();
  const mail = await waitForAppMail(member, /Zaproszenie do zespołu/);
  expect(mail.html).toContain(allowedName);
  expect(mail.html).not.toContain(otherName);
  const link = [...mail.html.matchAll(/href="([^"]*\/zaproszenie\/[^"]+)"/g)].map((m) => m[1].replace(/&amp;/g, "&"))[0];
  const page = await accept(browser, link, member);

  // Panel: tylko dozwolone wydarzenie, bez nowych wydarzeń, edycji i płatności.
  await expect(page.getByText(allowedName)).toBeVisible();
  await expect(page.getByText(otherName)).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Nowe wydarzenie" })).toHaveCount(0);
  await page.goto(`/admin/events/${allowed}`);
  const menu = page.getByRole("navigation", { name: "Menu wydarzenia" }).first();
  await expect(menu.getByRole("link", { name: "Uczestnicy" })).toBeVisible();
  await expect(menu.getByRole("link", { name: "Edycje" })).toHaveCount(0);
  await expect(menu.getByRole("link", { name: "Płatności" })).toHaveCount(0);
  const res = await page.goto(`/admin/events/${other}`);
  expect(res?.status()).toBe(404);
  await page.goto("/admin/events/new");
  await expect(page).toHaveURL(/\/admin\/?$/);

  // Baza: własna sesja członka (jak z konsoli przeglądarki) widzi i zmienia tylko dozwolone wydarzenie.
  // Sesja z linku logowania (zmiana hasła wylogowałaby członka z przeglądarki).
  const { data: magic } = await db.auth.admin.generateLink({ type: "magiclink", email: member });
  const client = anon();
  const { error: otpError } = await client.auth.verifyOtp({ token_hash: magic.properties!.hashed_token, type: "magiclink" });
  expect(otpError).toBeNull();
  const { data: visible } = await client.from("events").select("id").in("id", [allowed, other]);
  expect(visible?.map((e) => e.id)).toEqual([allowed]);
  const { data: updated } = await client.from("events").update({ name: "Przejęte" }).eq("id", other).select("id");
  expect(updated ?? []).toHaveLength(0);
  const { error: insertError } = await client
    .from("events")
    .insert({ organization_id: org!.id, name: "Nowe", slug: `e2e-nowe-${RUN}`, status: "draft", timezone: "Europe/Warsaw", starts_at: "2027-03-10T09:00:00Z", ends_at: "2027-03-10T17:00:00Z" });
  expect(insertError, "dodawanie wydarzeń bez dostępu do całej organizacji").not.toBeNull();
  const { error: sessionError } = await client
    .from("sessions")
    .insert({ event_id: other, title: "Obca sesja", starts_at: "2027-03-10T10:00:00Z", ends_at: "2027-03-10T11:00:00Z" });
  expect(sessionError).not.toBeNull();
  const { error: ownSessionError } = await client
    .from("sessions")
    .insert({ event_id: allowed, title: "Własna sesja", starts_at: "2027-03-10T10:00:00Z", ends_at: "2027-03-10T11:00:00Z" });
  expect(ownSessionError).toBeNull();

  // Właściciel rozszerza dostęp do wszystkich wydarzeń — drugie wydarzenie od razu dostępne.
  await ownerPage.goto("/admin/zespol");
  await expect(ownerPage.getByText(allowedName).first()).toBeVisible();
  await ownerPage.getByRole("button", { name: `Zmień dostęp: ${member}` }).click();
  const dialog = ownerPage.getByRole("dialog");
  await dialog.getByRole("radio", { name: /^Wszystkie wydarzenia/ }).check();
  await dialog.getByRole("button", { name: "Zapisz dostęp" }).click();
  await expect(ownerPage.getByText("Dostęp do wszystkich wydarzeń.")).toBeVisible();
  await page.goto("/admin");
  await expect(page.getByText(otherName)).toBeVisible();
  await expect(page.getByRole("link", { name: "Nowe wydarzenie" })).toBeVisible();
});
