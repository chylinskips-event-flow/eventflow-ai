import { expect, test } from "@playwright/test";
import { admin, loginWithMagicLink, state } from "../helpers";

// Własna strona wydarzenia: przełącznik w Ustawieniach → „Własna strona”, zapis adresu, link na stronie
// Eventro i w osadzonym formularzu, wybór widoku do osadzenia (agenda, prelegenci), lista przygotowań (program opcjonalny), błędny adres, wyłączenie.

test.use({ storageState: { cookies: [], origins: [] } });
const RUN = Date.now().toString(36);

test("przełącznik własnej strony: zapis, linki, lista przygotowań, wyłączenie", async ({ browser }) => {
  test.setTimeout(120_000);
  const db = admin();
  const { data: open } = await db.from("events").select("organization_id, starts_at, ends_at").eq("id", state().events.open.id).single();
  const { data: ev, error } = await db
    .from("events")
    .insert({
      organization_id: open!.organization_id,
      name: `E2E Własna Strona ${RUN}`,
      slug: `e2e-wlasna-strona-${RUN}`,
      status: "published",
      registration_open: true,
      requires_approval: false,
      timezone: "Europe/Warsaw",
      starts_at: open!.starts_at,
      ends_at: open!.ends_at,
    })
    .select("id, slug")
    .single();
  if (error) throw new Error(error.message);

  const page = await (await browser.newContext()).newPage();
  await loginWithMagicLink(page, "/login", state().organizerEmail);
  await expect(page).toHaveURL(/\/admin/);

  await page.goto(`/admin/events/${ev!.id}/settings?tab=formularz`);
  // Wybór widoku do osadzenia: kod i podgląd agendy.
  await expect(page.getByText(`<div data-eventro-event="${ev!.slug}"></div>`)).toBeVisible();
  await page.getByRole("radio", { name: "Agenda" }).click();
  await expect(page.getByText(`<div data-eventro-event="${ev!.slug}" data-eventro-view="agenda"></div>`)).toBeVisible();
  await expect(page.getByTitle("Podgląd osadzonego widoku: Agenda")).toHaveAttribute("src", new RegExp(`/embed/${ev!.slug}/agenda\\?`));
  await page.getByRole("radio", { name: "Prelegenci" }).click();
  await expect(page.getByText(/data-eventro-view="prelegenci"/)).toBeVisible();
  const toggle = page.locator("#own_site");
  await expect(toggle).toHaveAttribute("aria-checked", "false");
  await toggle.click();

  // Błędny adres: komunikat, nic nie zapisane.
  await page.locator("#external_site_url").fill("nie-adres");
  await page.getByRole("button", { name: "Zapisz", exact: true }).click();
  await expect(page.getByText(/Podaj poprawny adres strony/)).toBeVisible();
  const { data: still } = await db.from("events").select("external_site_url").eq("id", ev!.id).single();
  expect(still!.external_site_url).toBeNull();

  // Adres bez https:// — uzupełniony.
  await page.locator("#external_site_url").fill(`konferencja-${RUN}.example.com/2027`);
  await page.getByRole("button", { name: "Zapisz", exact: true }).click();
  await expect.poll(async () => (await db.from("events").select("external_site_url").eq("id", ev!.id).single()).data!.external_site_url)
    .toBe(`https://konferencja-${RUN}.example.com/2027`);

  // Lista przygotowań na pulpicie: program opcjonalny, link do własnej strony.
  await page.goto(`/admin/events/${ev!.id}`);
  await page.evaluate((id) => window.localStorage.removeItem(`eventro:checklist-hidden:${id}`), ev!.id);
  await page.reload();
  const programRow = page.locator("li").filter({ hasText: "Program" }).first();
  if (!(await programRow.isVisible())) {
    const expand = page.getByRole("button", { name: "Rozwiń checklistę" });
    if (await expand.isVisible()) await expand.click();
    await page.getByRole("button", { name: "Rozwiń wszystkie etapy" }).click();
  }
  await expect(page.locator("li").filter({ hasText: "Program" }).first()).toContainText("(opcjonalnie)");
  await expect(page.getByRole("link", { name: "Twoja strona" })).toHaveAttribute("href", `https://konferencja-${RUN}.example.com/2027`);

  // Strona wydarzenia w Eventro i osadzony formularz linkują do oficjalnej strony.
  await page.goto(`/e/${ev!.slug}`);
  await expect(page.getByRole("link", { name: /Oficjalna strona wydarzenia/ })).toHaveAttribute("href", `https://konferencja-${RUN}.example.com/2027`);
  await page.goto(`/embed/${ev!.slug}`);
  await expect(page.getByRole("link", { name: /Oficjalna strona wydarzenia/ })).toHaveAttribute("href", `https://konferencja-${RUN}.example.com/2027`);

  // Wyłączenie: adres usunięty, link znika.
  await page.goto(`/admin/events/${ev!.id}/settings?tab=formularz`);
  await expect(page.locator("#own_site")).toHaveAttribute("aria-checked", "true");
  await page.locator("#own_site").click();
  await page.getByRole("button", { name: "Zapisz", exact: true }).click();
  await expect.poll(async () => (await db.from("events").select("external_site_url").eq("id", ev!.id).single()).data!.external_site_url).toBeNull();
  await page.goto(`/e/${ev!.slug}`);
  await expect(page.getByRole("link", { name: /Oficjalna strona wydarzenia/ })).toHaveCount(0);
});
