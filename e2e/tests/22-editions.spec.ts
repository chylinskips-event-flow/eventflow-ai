import { expect, test } from "@playwright/test";
import { admin, loginWithMagicLink, state } from "../helpers";

// Serie i edycje: kolejna edycja jako kopia wydarzenia (bilety bez sprzedaży, agenda z prelegentami
// przesunięta o rok, bez uczestników), lista edycji w serii, seria na liście wydarzeń.
// Plik niezależny od innych: własne logowanie i własne wydarzenie w organizacji E2E.

test.describe.configure({ mode: "serial" });

const ORGANIZER_STATE = "e2e/.organizer-22.json";
const RUN = Date.now().toString(36);
const YEAR = new Date().getUTCFullYear() + 1;

test("logowanie organizatora (sesja dla testów edycji)", async ({ page }) => {
  await loginWithMagicLink(page, "/login", state().organizerEmail);
  await expect(page).toHaveURL(/\/admin/);
  await page.context().storageState({ path: ORGANIZER_STATE });
});

test.describe("edycje", () => {
  test.use({ storageState: ORGANIZER_STATE });

  test("kolejna edycja: kopia biletów i agendy z nowym terminem, bez uczestników; seria na liście", async ({ page }) => {
    const db = admin();
    const { data: org } = await db.from("organizations").select("id").eq("slug", "e2e-org").single();
    const start = `${YEAR}-05-10T06:00:00.000Z`;
    const { data: ev, error } = await db
      .from("events")
      .insert({
        organization_id: org!.id,
        slug: `e2e-22-forum-${RUN}`,
        name: `E2E Forum ${YEAR}`,
        status: "completed",
        timezone: "Europe/Warsaw",
        starts_at: start,
        ends_at: `${YEAR}-05-10T15:00:00.000Z`,
        location: "Łódź",
      })
      .select("id, name")
      .single();
    if (error || !ev) throw new Error(`[22] wydarzenie: ${error?.message}`);
    await db.from("ticket_types").insert({ event_id: ev.id, name: "Standard", price: 0, quantity_total: 100, quantity_sold: 40 });
    const { data: speaker } = await db.from("speakers").insert({ event_id: ev.id, first_name: "Anna", last_name: "Nowak" }).select("id").single();
    const { data: session } = await db
      .from("sessions")
      .insert({ event_id: ev.id, title: "Otwarcie", starts_at: `${YEAR}-05-10T07:00:00.000Z`, ends_at: `${YEAR}-05-10T07:30:00.000Z` })
      .select("id")
      .single();
    await db.from("session_speakers").insert({ session_id: session!.id, speaker_id: speaker!.id });
    await db.from("attendees").insert({ event_id: ev.id, email: `e2e-22-${RUN}@example.com`, first_name: "Jan", status: "approved" });

    await page.goto(`/admin/events/${ev.id}/edycje`);
    await expect(page.getByRole("heading", { level: 1, name: "Edycje" })).toBeVisible();
    const name = page.getByLabel(/Nazwa nowej edycji/);
    await expect(name).toHaveValue(`E2E Forum ${YEAR + 1}`);
    await page.locator("#edition_slug").fill(`e2e-22-forum-next-${RUN}`);
    await page.getByRole("button", { name: "Utwórz edycję" }).click();

    await expect(page).toHaveURL(/\/edycje\?utworzono=1$/, { timeout: 30_000 });
    await expect(page.getByText("To jest nowa edycja (szkic).")).toBeVisible();
    const newId = /\/admin\/events\/([0-9a-f-]+)\/edycje/.exec(page.url())![1];
    expect(newId).not.toBe(ev.id);

    // Lista edycji: obie w serii, poprzednia z uczestnikiem.
    await expect(page.getByRole("heading", { name: /Seria „E2E Forum”/ })).toBeVisible();
    await expect(page.getByText("2 edycje")).toBeVisible();
    await expect(page.getByRole("link", { name: ev.name })).toBeVisible();

    const { data: copy } = await db.from("events").select("name, status, starts_at, series_id").eq("id", newId).single();
    expect(copy).toMatchObject({ name: `E2E Forum ${YEAR + 1}`, status: "draft" });
    expect(new Date(copy!.starts_at).toISOString()).toBe(`${YEAR + 1}-05-10T06:00:00.000Z`);
    const { data: orig } = await db.from("events").select("series_id").eq("id", ev.id).single();
    expect(copy!.series_id).toBeTruthy();
    expect(orig!.series_id).toBe(copy!.series_id);

    const { data: tickets } = await db.from("ticket_types").select("name, quantity_sold").eq("event_id", newId);
    expect(tickets).toEqual([{ name: "Standard", quantity_sold: 0 }]);
    const { data: sessions } = await db.from("sessions").select("title, starts_at, session_speakers(speakers(first_name))").eq("event_id", newId);
    expect(sessions).toHaveLength(1);
    expect(new Date(sessions![0].starts_at).toISOString()).toBe(`${YEAR + 1}-05-10T07:00:00.000Z`);
    expect(JSON.stringify(sessions)).toContain("Anna");
    const { count: attendees } = await db.from("attendees").select("id", { count: "exact", head: true }).eq("event_id", newId);
    expect(attendees).toBe(0);

    // Lista wydarzeń: nazwa serii na karcie.
    await page.goto("/admin");
    const card = page.getByRole("article").filter({ hasText: `E2E Forum ${YEAR + 1}` });
    await expect(card.getByText("Seria: E2E Forum")).toBeVisible();
  });
});
