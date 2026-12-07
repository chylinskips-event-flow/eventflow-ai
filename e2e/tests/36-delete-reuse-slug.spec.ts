import { expect, test, type Page } from "@playwright/test";
import { admin, loginWithMagicLink, state } from "../helpers";

// Usunięcie wydarzenia zwalnia jego adres: nowe wydarzenie o tej samej nazwie dostaje ten sam adres.

test.use({ storageState: { cookies: [], origins: [] } });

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

async function createEvent(page: Page, name: string): Promise<string> {
  await page.goto("/admin/events/new");
  await page.locator("#name").fill(name);
  await expect(page.getByText("Adres jest wolny.")).toBeVisible();
  await pick(page, "starts_at", 15, "10");
  await pick(page, "ends_at", 15, "18");
  await page.getByRole("button", { name: "Utwórz event" }).click();
  await expect(page).toHaveURL(/\/admin\/events\/[0-9a-f-]{36}/);
  return /\/admin\/events\/([0-9a-f-]{36})/.exec(page.url())![1];
}

test("usunięte wydarzenie zwalnia adres: ta sama nazwa i adres w nowym wydarzeniu", async ({ browser }) => {
  test.setTimeout(120_000);
  const page = await (await browser.newContext()).newPage();
  await loginWithMagicLink(page, "/login", state().organizerEmail);
  await expect(page).toHaveURL(/\/admin/);

  const name = `E2E Ponowna Nazwa ${Date.now().toString(36)}`;
  const firstId = await createEvent(page, name);
  const { data: first } = await admin().from("events").select("slug").eq("id", firstId).single();
  const slug = first!.slug as string;

  await page.goto(`/admin/events/${firstId}/settings?tab=strefa-niebezpieczna`);
  await page.getByRole("button", { name: "Usuń wydarzenie" }).first().click();
  await page.locator("#delete-confirm").fill(name);
  await page.getByRole("button", { name: "Usuń trwale" }).click();
  await expect(page).toHaveURL(/\/admin\/?$/);

  const { data: deleted } = await admin().from("events").select("slug, deleted_at").eq("id", firstId).single();
  expect(deleted!.deleted_at).not.toBeNull();
  expect(deleted!.slug).toBe(`${slug}-usuniete-${firstId.replace(/-/g, "").slice(0, 8)}`);

  const secondId = await createEvent(page, name);
  expect(secondId).not.toBe(firstId);
  const { data: second } = await admin().from("events").select("slug").eq("id", secondId).single();
  expect(second!.slug).toBe(slug);
});
