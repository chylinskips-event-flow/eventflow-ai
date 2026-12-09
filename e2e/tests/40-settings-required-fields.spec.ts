import { expect, test } from "@playwright/test";
import { admin, loginWithMagicLink, state } from "../helpers";

// Ustawienia → Ogólne: obowiązkowe dane uczestnika i grywalizacja. Po zapisie pola wyboru zostają
// zaznaczone (bez resetu formularza po akcji), a kolejny zapis ich nie kasuje.

test.use({ storageState: { cookies: [], origins: [] } });
const RUN = Date.now().toString(36);

test("obowiązkowe pola i grywalizacja: zapis, stan po zapisie, drugi zapis", async ({ browser }) => {
  test.setTimeout(120_000);
  const db = admin();
  const { data: open } = await db.from("events").select("organization_id, starts_at, ends_at").eq("id", state().events.open.id).single();
  const { data: ev, error } = await db
    .from("events")
    .insert({
      organization_id: open!.organization_id,
      name: `E2E Pola ${RUN}`,
      slug: `e2e-pola-${RUN}`,
      status: "published",
      registration_open: true,
      requires_approval: false,
      gamification_enabled: false,
      timezone: "Europe/Warsaw",
      starts_at: open!.starts_at,
      ends_at: open!.ends_at,
    })
    .select("id")
    .single();
  if (error) throw new Error(error.message);
  const id = ev!.id as string;

  const page = await (await browser.newContext()).newPage();
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await loginWithMagicLink(page, "/login", state().organizerEmail);
  await expect(page).toHaveURL(/\/admin/);
  await page.goto(`/admin/events/${id}/settings?tab=ogolne`);

  const firma = page.getByRole("checkbox", { name: "Firma", exact: true });
  const stanowisko = page.getByRole("checkbox", { name: "Stanowisko", exact: true });
  await firma.check();
  await stanowisko.check();
  await page.locator("#requires_approval").click();
  await page.locator("#gamification_enabled").click();
  await page.getByRole("button", { name: "Zapisz zmiany" }).click();
  await expect(page.getByText("Zapisano zmiany.")).toBeVisible();
  await expect(page.getByText("Coś poszło nie tak")).toHaveCount(0);

  // Pola zostają zaznaczone po zapisie.
  await expect(firma).toBeChecked();
  await expect(stanowisko).toBeChecked();
  const { data: saved } = await db
    .from("events")
    .select("required_attendee_fields, gamification_enabled, requires_approval")
    .eq("id", id)
    .single();
  expect(saved).toMatchObject({ gamification_enabled: true, requires_approval: true });
  expect([...(saved!.required_attendee_fields as string[])].sort()).toEqual(["company", "job_title"]);

  // Drugi zapis (np. zmiana nazwy) nie kasuje obowiązkowych pól.
  await page.locator("#name").fill(`E2E Pola zmienione ${RUN}`);
  await page.getByRole("button", { name: "Zapisz zmiany" }).click();
  await expect
    .poll(async () => (await db.from("events").select("name").eq("id", id).single()).data!.name)
    .toBe(`E2E Pola zmienione ${RUN}`);
  const { data: again } = await db.from("events").select("required_attendee_fields, gamification_enabled").eq("id", id).single();
  expect([...(again!.required_attendee_fields as string[])].sort()).toEqual(["company", "job_title"]);
  expect(again!.gamification_enabled).toBe(true);

  // Po odświeżeniu stan z bazy.
  await page.reload();
  await expect(firma).toBeChecked();
  await expect(stanowisko).toBeChecked();
  expect(errors).toEqual([]);
});
