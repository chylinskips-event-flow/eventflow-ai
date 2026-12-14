import { expect, test, type Page } from "@playwright/test";
import { admin, loginWithMagicLink, state } from "../helpers";

// Etapy przygotowań z premierą: program (agenda i prelegenci) oraz partnerzy są ukryci przed gośćmi
// i uczestnikami, dopóki organizator nie zamknie etapu na pulpicie. Strona wydarzenia, osadzona
// agenda, strona sesji i wizytówka partnera nie pokazują ukrytej treści. Nowe wydarzenie z formularza
// zaczyna z ukrytym programem i partnerami.
//
// Plik jest niezależny od innych: własne logowanie i własne wydarzenie w organizacji E2E.

test.describe.configure({ mode: "serial" });

const ORGANIZER_STATE = "e2e/.organizer-42.json";
const NO_SESSION = { storageState: { cookies: [], origins: [] } };
const RUN = Date.now().toString(36);
const SESSION_TITLE = `Sesja premierowa ${RUN}`;
const SPEAKER = `Prelegentka${RUN}`;
const PARTNER = `Partner premierowy ${RUN}`;

let ev: { id: string; slug: string };
let sessionId = "";
let partnerId = "";

function at(daysFromNow: number, hour: number) {
  const d = new Date();
  d.setUTCDate(d.getUTCDate() + daysFromNow);
  d.setUTCHours(hour, 0, 0, 0);
  return d.toISOString();
}

async function pick(page: Page, fieldId: string, day: number, hour: string) {
  await page.locator(`#${fieldId}`).click();
  const popover = page.getByRole("dialog");
  await popover.getByRole("button").nth(1).click();
  await popover.getByRole("button", { name: String(day), exact: true }).click();
  await popover.getByRole("combobox", { name: "Godzina" }).click();
  await page.getByRole("option", { name: hour, exact: true }).click();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toBeHidden();
}

async function flags() {
  const { data } = await admin()
    .from("events")
    .select("program_hidden, program_released_at, partners_hidden")
    .eq("id", ev.id)
    .single();
  return data as { program_hidden: boolean; program_released_at: string | null; partners_hidden: boolean };
}

test("przygotowanie: wydarzenie z ukrytym programem i partnerami, logowanie organizatora", async ({ page }) => {
  const db = admin();
  const { data: org } = await db.from("organizations").select("id").eq("slug", "e2e-org").single();
  const { data: event, error } = await db
    .from("events")
    .insert({
      organization_id: org!.id,
      slug: `e2e-42-${RUN}`,
      name: `E2E42 ${RUN}`,
      status: "published",
      registration_open: true,
      requires_approval: false,
      timezone: "Europe/Warsaw",
      starts_at: at(20, 8),
      ends_at: at(20, 16),
      program_hidden: true,
      partners_hidden: true,
    })
    .select("id, slug")
    .single();
  if (error || !event) throw new Error(`[42] wydarzenie: ${error?.message ?? "brak"}`);
  ev = event;
  const { data: speaker } = await db.from("speakers").insert({ event_id: ev.id, first_name: SPEAKER, last_name: "Testowa" }).select("id").single();
  const { data: session } = await db
    .from("sessions")
    .insert({ event_id: ev.id, title: SESSION_TITLE, room: "Sala A", starts_at: at(20, 9), ends_at: at(20, 10) })
    .select("id")
    .single();
  sessionId = session!.id;
  await db.from("session_speakers").insert({ session_id: sessionId, speaker_id: speaker!.id });
  const { data: partner } = await db.from("partners").insert({ event_id: ev.id, name: PARTNER, tier: "gold" }).select("id").single();
  partnerId = partner!.id;

  await loginWithMagicLink(page, "/login", state().organizerEmail);
  await expect(page).toHaveURL(/\/admin/);
  await page.context().storageState({ path: ORGANIZER_STATE });
});

test("gość nie widzi ukrytego programu ani partnerów", async ({ browser }) => {
  const ctx = await browser.newContext(NO_SESSION);
  const page = await ctx.newPage();
  await page.goto(`/e/${ev.slug}`);
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await expect(page.getByText(SESSION_TITLE)).toHaveCount(0);
  await expect(page.getByText(SPEAKER)).toHaveCount(0);
  await expect(page.getByText(PARTNER)).toHaveCount(0);

  await page.goto(`/embed/${ev.slug}/agenda`);
  await expect(page.getByText("Program pojawi się wkrótce.")).toBeVisible();
  await page.goto(`/embed/${ev.slug}/prelegenci`);
  await expect(page.getByText("Lista prelegentów pojawi się wkrótce.")).toBeVisible();

  expect((await ctx.request.get(`/e/${ev.slug}/agenda/${sessionId}`)).status()).toBe(404);
  expect((await ctx.request.get(`/e/${ev.slug}/partners/${partnerId}`)).status()).toBe(404);
  await page.goto(`/e/${ev.slug}/partners`);
  await expect(page.getByText("Partnerzy pojawią się wkrótce.", { exact: false })).toBeVisible();
  await ctx.close();
});

test.describe("panel organizatora", () => {
  test.use({ storageState: ORGANIZER_STATE });

  test("pasek premiery w agendzie i u partnerów", async ({ page }) => {
    await page.goto(`/admin/events/${ev.id}/sessions`);
    await expect(page.getByText(/ukryci przed uczestnikami do premiery etapu „Program”/)).toBeVisible();
    await page.goto(`/admin/events/${ev.id}/partners`);
    await expect(page.getByText(/ukryci przed uczestnikami do premiery etapu „Partnerzy i atrakcje”/)).toBeVisible();
  });

  test("zamknięcie etapu „Program” pokazuje agendę gościom; partnerzy dalej ukryci", async ({ page, browser }) => {
    await page.goto(`/admin/events/${ev.id}`);
    await page.evaluate((id) => window.localStorage.removeItem(`eventro:checklist-hidden:${id}`), ev.id);
    await page.reload();
    const stage = page.getByRole("region", { name: /Program$/ });
    if (!(await stage.isVisible())) await page.getByRole("button", { name: "Rozwiń checklistę" }).click();
    await expect(stage).toContainText(/ukryte przed uczestnikami/i);
    await expect(stage).toContainText("Program pojawi się wkrótce");

    await stage.getByRole("button", { name: "Zamknij etap i pokaż uczestnikom" }).click();
    await stage.getByRole("button", { name: "Pokaż teraz" }).click();
    await expect.poll(async () => (await flags()).program_hidden).toBe(false);
    expect((await flags()).program_released_at).not.toBeNull();
    expect((await flags()).partners_hidden).toBe(true);
    await expect(stage).toContainText("Widoczne dla uczestników");

    const ctx = await browser.newContext(NO_SESSION);
    const guest = await ctx.newPage();
    await guest.goto(`/e/${ev.slug}`);
    await expect(guest.getByText(SESSION_TITLE).first()).toBeVisible();
    await expect(guest.getByText(PARTNER)).toHaveCount(0);
    expect((await ctx.request.get(`/e/${ev.slug}/agenda/${sessionId}`)).status()).toBe(200);
    await ctx.close();

    // Ponowne ukrycie działa od razu.
    await stage.getByRole("button", { name: "Ukryj do premiery" }).click();
    await expect.poll(async () => (await flags()).program_hidden).toBe(true);
  });

  test("nowe wydarzenie z formularza zaczyna z ukrytym programem i partnerami", async ({ page }) => {
    await page.goto("/admin/events/new");
    await page.locator("#name").fill(`E2E42 nowe ${RUN}`);
    await expect(page.getByText("Adres jest wolny.")).toBeVisible();
    await pick(page, "starts_at", 15, "10");
    await pick(page, "ends_at", 15, "18");
    await page.getByRole("button", { name: "Utwórz event" }).click();
    await expect(page).toHaveURL(/\/admin\/events\/[0-9a-f-]{36}/);
    const id = /\/admin\/events\/([0-9a-f-]{36})/.exec(page.url())![1];
    const { data } = await admin().from("events").select("program_hidden, partners_hidden").eq("id", id).single();
    // Sprzątanie: wydarzenie nie zajmuje limitu pakietu w kolejnych plikach.
    await admin().from("events").update({ deleted_at: new Date().toISOString() }).eq("id", id);
    expect(data).toEqual({ program_hidden: true, partners_hidden: true });
  });
});
