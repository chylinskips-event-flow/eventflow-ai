import { expect, test } from "@playwright/test";
import { admin, appMails, linksIn, loginWithMagicLink, state, waitForAppMail } from "../helpers";

// Mail do uczestników przy premierze etapu: organizator przy „Pokaż teraz” może od razu wysłać
// zatwierdzonym uczestnikom mail z osobistym linkiem do panelu (z opcjonalnym dopiskiem). Każdy
// dostaje go raz — ponowna premiera wysyła tylko do osób bez maila (np. zapisanych, gdy etap był
// ukryty). Partnerów można pokazać bez maila i powiadomić później osobnym przyciskiem.
//
// Plik jest niezależny od innych: własne logowanie i własne wydarzenie w organizacji E2E.

test.describe.configure({ mode: "serial" });

const ORGANIZER_STATE = "e2e/.organizer-43.json";
const RUN = Date.now().toString(36);
const NOTE = `Polecamy panel otwierający ${RUN}`;
const mail = (name: string) => `${name}.${RUN}@e2e.test`;
const ANNA = mail("anna43");
const BARTEK = mail("bartek43");
const CELINA = mail("celina43"); // oczekuje na zatwierdzenie — bez maila
const DAREK = mail("darek43"); // zapisany, gdy program był ponownie ukryty

let ev: { id: string; slug: string };
const tokens: Record<string, string> = {};

function at(daysFromNow: number, hour: number) {
  const d = new Date();
  d.setUTCDate(d.getUTCDate() + daysFromNow);
  d.setUTCHours(hour, 0, 0, 0);
  return d.toISOString();
}

async function addAttendee(email: string, first: string, status: "approved" | "pending") {
  const { data, error } = await admin()
    .from("attendees")
    .insert({ event_id: ev.id, first_name: first, last_name: "Testowy", email, status })
    .select("qr_code_token")
    .single();
  if (error || !data) throw new Error(`[43] uczestnik: ${error?.message ?? "brak"}`);
  tokens[email] = data.qr_code_token;
}

const programMails = async (to: string) => (await appMails(to)).filter((m) => /Program wydarzenia/.test(m.subject));
const partnerMails = async (to: string) => (await appMails(to)).filter((m) => /Poznaj partnerów/.test(m.subject));

test("przygotowanie: wydarzenie z ukrytym programem, uczestnicy, logowanie organizatora", async ({ page }) => {
  const db = admin();
  const { data: org } = await db.from("organizations").select("id").eq("slug", "e2e-org").single();
  const { data: event, error } = await db
    .from("events")
    .insert({
      organization_id: org!.id,
      slug: `e2e-43-${RUN}`,
      name: `E2E43 ${RUN}`,
      status: "published",
      registration_open: true,
      requires_approval: false,
      timezone: "Europe/Warsaw",
      starts_at: at(25, 8),
      ends_at: at(25, 16),
      program_hidden: true,
      partners_hidden: true,
    })
    .select("id, slug")
    .single();
  if (error || !event) throw new Error(`[43] wydarzenie: ${error?.message ?? "brak"}`);
  ev = event;
  await db.from("sessions").insert({ event_id: ev.id, title: `Sesja ${RUN}`, room: "Sala A", starts_at: at(25, 9), ends_at: at(25, 10) });
  await db.from("partners").insert({ event_id: ev.id, name: `Partner ${RUN}`, tier: "gold" });
  await addAttendee(ANNA, "Anna", "approved");
  await addAttendee(BARTEK, "Bartek", "approved");
  await addAttendee(CELINA, "Celina", "pending");

  await loginWithMagicLink(page, "/login", state().organizerEmail);
  await expect(page).toHaveURL(/\/admin/);
  await page.context().storageState({ path: ORGANIZER_STATE });
});

test.describe("panel organizatora", () => {
  test.use({ storageState: ORGANIZER_STATE });

  async function openStage(page: import("@playwright/test").Page, name: RegExp) {
    await page.goto(`/admin/events/${ev.id}`);
    const checklist = page.getByRole("button", { name: "Rozwiń checklistę" });
    await expect(page.getByRole("button", { name: /Rozwiń checklistę|Zwiń checklistę/ })).toBeVisible();
    if (await checklist.isVisible()) await checklist.click();
    const toggle = page.getByRole("button", { name: "Rozwiń wszystkie etapy" });
    if (await toggle.isVisible()) await toggle.click();
    return page.getByRole("region", { name });
  }

  test("premiera programu z mailem i dopiskiem trafia tylko do zatwierdzonych", async ({ page }) => {
    const stage = await openStage(page, /Program$/);
    await stage.getByRole("button", { name: "Zamknij etap i pokaż uczestnikom" }).click();
    const optIn = stage.getByRole("checkbox", { name: /Wyślij mail do 2 zarejestrowanych uczestników/ });
    await expect(optIn).toBeChecked();
    await stage.getByLabel("Dopisek od organizatora (opcjonalnie)").fill(NOTE);
    await stage.getByRole("button", { name: "Pokaż teraz" }).click();

    const toAnna = await waitForAppMail(ANNA, /Program wydarzenia E2E43 .* jest już dostępny/);
    await waitForAppMail(BARTEK, /Program wydarzenia/);
    expect(toAnna.html).toContain(NOTE);
    expect(toAnna.html).toContain("Cześć, Anna!");
    expect(linksIn(toAnna.html).some((href) => href.endsWith(`/a/${tokens[ANNA]}`))).toBe(true);
    await expect(stage).toContainText("Mail o premierze wysłany do 2 osób.");
    expect(await programMails(CELINA)).toHaveLength(0);
  });

  test("ponowna premiera programu wysyła mail tylko osobom bez niego", async ({ page }) => {
    let stage = await openStage(page, /Program$/);
    await stage.getByRole("button", { name: "Ukryj do premiery" }).click();
    await expect(stage.getByRole("button", { name: "Zamknij etap i pokaż uczestnikom" })).toBeVisible();
    await addAttendee(DAREK, "Darek", "approved");
    stage = await openStage(page, /Program$/);

    await stage.getByRole("button", { name: "Zamknij etap i pokaż uczestnikom" }).click();
    await expect(stage.getByRole("checkbox", { name: /Wyślij mail do 1 zarejestrowanego uczestnika/ })).toBeChecked();
    await stage.getByRole("button", { name: "Pokaż teraz" }).click();
    const toDarek = await waitForAppMail(DAREK, /Program wydarzenia/);
    expect(toDarek.html).toContain(NOTE); // dopisek z pierwszej premiery
    await expect(stage).toContainText("Mail o premierze wysłany do 3 osób.");

    expect(await programMails(ANNA)).toHaveLength(1);
    expect(await programMails(BARTEK)).toHaveLength(1);
  });

  test("partnerzy pokazani bez maila, powiadomienie później osobnym przyciskiem", async ({ page }) => {
    const stage = await openStage(page, /Partnerzy i atrakcje$/);
    await stage.getByRole("button", { name: "Zamknij etap i pokaż uczestnikom" }).click();
    await stage.getByRole("checkbox", { name: /Wyślij mail do 3 zarejestrowanych uczestników/ }).click();
    await stage.getByRole("button", { name: "Pokaż teraz" }).click();
    await expect(stage).toContainText("Widoczne dla uczestników");
    expect(await partnerMails(ANNA)).toHaveLength(0);

    await stage.getByRole("button", { name: "Powiadom uczestników mailem (3)" }).click();
    await stage.getByRole("button", { name: "Wyślij", exact: true }).click();
    await waitForAppMail(DAREK, /Poznaj partnerów wydarzenia E2E43/);
    await expect(stage).toContainText("Mail o premierze wysłany do 3 osób.");
    expect(await partnerMails(ANNA)).toHaveLength(1);
    expect(await partnerMails(CELINA)).toHaveLength(0);
  });
});
