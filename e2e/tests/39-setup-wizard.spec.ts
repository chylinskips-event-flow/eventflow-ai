import { expect, test } from "@playwright/test";
import { admin, loginWithMagicLink, state } from "../helpers";

// Kreator scenariuszy: otwiera się sam przy nowym wydarzeniu (?kreator=1), 4 pytania i podsumowanie,
// zapis profilu i ustawień (własna strona, akceptacja), plan kroków na pulpicie, zmiana planu.

test.use({ storageState: { cookies: [], origins: [] } });
const RUN = Date.now().toString(36);

test("kreator planu: odpowiedzi, plan na pulpicie, zmiana scenariusza", async ({ browser }) => {
  test.setTimeout(120_000);
  const db = admin();
  const { data: open } = await db.from("events").select("organization_id, starts_at, ends_at").eq("id", state().events.open.id).single();
  const { data: ev, error } = await db
    .from("events")
    .insert({
      organization_id: open!.organization_id,
      name: `E2E Kreator ${RUN}`,
      slug: `e2e-kreator-${RUN}`,
      status: "draft",
      registration_open: true,
      requires_approval: false,
      timezone: "Europe/Warsaw",
      starts_at: open!.starts_at,
      ends_at: open!.ends_at,
    })
    .select("id")
    .single();
  if (error) throw new Error(error.message);
  const id = ev!.id as string;

  const page = await (await browser.newContext()).newPage();
  await loginWithMagicLink(page, "/login", state().organizerEmail);
  await expect(page).toHaveURL(/\/admin/);

  // Bez ?kreator=1: okno zamknięte, zachęta w liście przygotowań.
  await page.goto(`/admin/events/${id}`);
  await expect(page.getByText("Odpowiedz na 4 pytania")).toBeVisible();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  // Pierwsze wejście: przycisk „Dopasuj plan” w nagłówku listy mruga; przy kolejnym już nie.
  const planButton = page.getByRole("button", { name: "Dopasuj plan" }).first();
  await expect(planButton).toHaveClass(/attention-blink/);
  await page.reload();
  await expect(page.getByText("Odpowiedz na 4 pytania")).toBeVisible();
  await expect(planButton).not.toHaveClass(/attention-blink/);

  // Nowe wydarzenie: kreator otwiera się sam.
  await page.goto(`/admin/events/${id}?kreator=1`);
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByRole("heading", { name: "Gdzie uczestnicy znajdą informacje o wydarzeniu?" })).toBeVisible();
  await expect(dialog.getByText("Pytanie 1 z 4")).toBeVisible();

  // 1. Własna strona — bez adresu nie przejdzie dalej.
  await dialog.getByRole("radio", { name: /Mam własną stronę/ }).click();
  await expect(dialog.getByRole("button", { name: "Dalej" })).toBeDisabled();
  await dialog.locator("#wizard_site_url").fill(`forum-${RUN}.example.com`);
  await dialog.getByRole("button", { name: "Dalej" }).click();
  // 2. Akceptacja zgłoszeń.
  await expect(dialog.getByRole("heading", { name: "Jak uczestnicy się zapisują?" })).toBeVisible();
  await dialog.getByRole("radio", { name: /Rejestracja z akceptacją/ }).click();
  await dialog.getByRole("button", { name: "Dalej" }).click();
  // 3. Program (domyślnie tak).
  await expect(dialog.getByRole("radio", { name: /Tak, jest agenda/ })).toHaveAttribute("aria-checked", "true");
  await dialog.getByRole("button", { name: "Dalej" }).click();
  // 4. Dodatki.
  await dialog.getByRole("checkbox", { name: /Grywalizacja/ }).click();
  await dialog.getByRole("checkbox", { name: /Posiłki/ }).click();
  await expect(dialog.getByRole("checkbox", { name: /Posiłki/ })).toHaveAttribute("aria-checked", "true");
  await dialog.getByRole("button", { name: "Dalej" }).click();
  // Podsumowanie.
  await expect(dialog.getByRole("heading", { name: "Twój plan przygotowań" })).toBeVisible();
  for (const title of ["Twoja strona", "Rejestracja z akceptacją", "Agenda", "Prelegenci", "Zadania grywalizacji", "Posiłki", "Opublikuj"]) {
    await expect(dialog.getByRole("listitem").filter({ hasText: title }).first()).toBeVisible();
  }
  await expect(dialog.getByText("Włączymy akceptację zgłoszeń.")).toBeVisible();
  // Wstecz zachowuje odpowiedzi.
  await dialog.getByRole("button", { name: "Wstecz" }).click();
  await expect(dialog.getByRole("checkbox", { name: /Grywalizacja/ })).toHaveAttribute("aria-checked", "true");
  await dialog.getByRole("button", { name: "Dalej" }).click();
  await dialog.getByRole("button", { name: "Zapisz plan" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);

  const { data: saved } = await db.from("events").select("setup_profile, external_site_url, requires_approval").eq("id", id).single();
  expect(saved).toMatchObject({
    external_site_url: `https://forum-${RUN}.example.com/`,
    requires_approval: true,
    setup_profile: { site: "own", entry: "approval", program: true, partners: false, gamification: true, mixer: false, onsite: ["meals"] },
  });

  // Plan na pulpicie.
  await expect(page.getByText("Plan: własna strona · rejestracja z akceptacją · agenda · grywalizacja · posiłki")).toBeVisible();
  // Etapy są rozwijane — domyślnie otwarty tylko bieżący.
  await page.getByRole("button", { name: "Rozwiń wszystkie etapy" }).click();
  const checklist = page.locator("li").filter({ hasText: "Zadania grywalizacji" });
  await expect(checklist.getByRole("link", { name: "Przejdź" })).toHaveAttribute("href", `/admin/events/${id}/quests`);
  await expect(page.locator("li").filter({ hasText: "Posiłki" }).getByRole("link", { name: "Przejdź" })).toHaveAttribute(
    "href",
    `/admin/events/${id}/meals`,
  );
  await expect(page.getByText("Odpowiedz na 4 pytania")).toHaveCount(0);
  // Krok „Twoja strona” zrobiony (adres zapisany).
  await expect(page.locator("li").filter({ hasText: "Twoja strona" }).first()).toContainText("zrobione");

  // Zmiana planu: strona w Eventro, bezpłatna rejestracja, bez dodatków.
  await page.getByRole("button", { name: "Zmień plan" }).click();
  await expect(dialog.getByRole("radio", { name: /Mam własną stronę/ })).toHaveAttribute("aria-checked", "true");
  await dialog.getByRole("radio", { name: /Strona w Eventro/ }).click();
  await dialog.getByRole("button", { name: "Dalej" }).click();
  await dialog.getByRole("radio", { name: /Bezpłatna rejestracja/ }).click();
  await dialog.getByRole("button", { name: "Dalej" }).click();
  await dialog.getByRole("radio", { name: /Nie, bez programu/ }).click();
  await dialog.getByRole("button", { name: "Dalej" }).click();
  await dialog.getByRole("checkbox", { name: /Grywalizacja/ }).click();
  await dialog.getByRole("checkbox", { name: /Posiłki/ }).click();
  await dialog.getByRole("button", { name: "Dalej" }).click();
  await dialog.getByRole("button", { name: "Zapisz plan" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page.getByText("Plan: strona w Eventro · bezpłatna rejestracja")).toBeVisible();
  await expect(page.locator("li").filter({ hasText: "Zadania grywalizacji" })).toHaveCount(0);

  const { data: changed } = await db.from("events").select("external_site_url, requires_approval").eq("id", id).single();
  expect(changed).toEqual({ external_site_url: null, requires_approval: false });
});
