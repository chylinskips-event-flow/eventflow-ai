import { expect, test, type Page } from "@playwright/test";
import { admin, loginWithMagicLink, state } from "../helpers";

// Układ strony wydarzenia: bloki stałe i sekcje na jednej liście (Treść → Sekcje strony),
// nowe sekcje (liczby, wideo), zmiana kolejności klawiaturą i ukrycie bloku — widoczne na stronie publicznej.

test.describe.configure({ mode: "serial" });

const ORGANIZER_STATE = "e2e/.organizer-26.json";
const RUN = Date.now().toString(36);
let event = { id: "", slug: "" };

test("przygotowanie: wydarzenie z agendą i logowanie", async ({ page }) => {
  const db = admin();
  const { data: open } = await db.from("events").select("organization_id, starts_at, ends_at").eq("id", state().events.open.id).single();
  const { data: created } = await db
    .from("events")
    .insert({
      organization_id: open!.organization_id,
      name: `E2E Układ ${RUN}`,
      slug: `e2e-uklad-${RUN}`,
      status: "published",
      timezone: "Europe/Warsaw",
      starts_at: open!.starts_at,
      ends_at: open!.ends_at,
    })
    .select("id, slug")
    .single();
  event = created!;
  await db.from("sessions").insert({ event_id: event.id, title: "Sesja testowa układu", starts_at: open!.starts_at, ends_at: open!.ends_at });

  await loginWithMagicLink(page, "/login", state().organizerEmail);
  await expect(page).toHaveURL(/\/admin/);
  await page.context().storageState({ path: ORGANIZER_STATE });
});

const rowNames = (page: Page) =>
  page.getByRole("list", { name: "Układ strony wydarzenia" }).locator(":scope > li").evaluateAll((lis) =>
    lis.map((li) => (li.querySelector("[data-slot=badge]")?.textContent ?? li.querySelector("span")?.textContent ?? "").trim()),
  );

test.describe("organizator", () => {
  test.use({ storageState: ORGANIZER_STATE });

  test("dodaje liczby i wideo, przenosi liczby na górę, ukrywa agendę", async ({ page }) => {
    await page.goto(`/admin/events/${event.id}/content?tab=strona`);
    const list = page.getByRole("list", { name: "Układ strony wydarzenia" });
    await expect(list.getByText("Blok stały", { exact: false })).toHaveCount(5);
    expect(await rowNames(page)).toEqual(["O wydarzeniu", "Prelegenci", "Agenda", "Partnerzy", "Rejestracja i bilety"]);

    // Liczby
    await page.getByRole("button", { name: "Dodaj sekcję" }).click();
    await page.getByRole("button", { name: /^Liczby/ }).click();
    await page.getByRole("button", { name: "Edytuj sekcję: Liczby" }).click();
    await page.getByLabel("Nagłówek (opcjonalnie)").fill("W liczbach");
    await page.getByLabel("Liczba 1").fill("300+");
    await page.getByLabel("Podpis 1").fill("uczestników");
    await page.getByRole("button", { name: "Zapisz" }).click();
    await expect(page.getByRole("dialog")).toHaveCount(0);

    // Wideo — zły link, potem dobry
    await page.getByRole("button", { name: "Dodaj sekcję" }).click();
    await page.getByRole("button", { name: /^Wideo/ }).click();
    await page.getByRole("button", { name: "Edytuj sekcję: Wideo" }).click();
    await page.getByLabel("Link do filmu (YouTube albo Vimeo)").fill("https://example.com/film");
    await expect(page.getByText("Nie rozpoznaję tego linku")).toBeVisible();
    await page.getByLabel("Link do filmu (YouTube albo Vimeo)").fill("https://youtu.be/dQw4w9WgXcQ");
    await expect(page.getByText(/Rozpoznano film z YouTube/)).toBeVisible();
    await page.getByRole("button", { name: "Zapisz" }).click();
    await expect(page.getByRole("dialog")).toHaveCount(0);

    expect(await rowNames(page)).toEqual(["O wydarzeniu", "Prelegenci", "Agenda", "Partnerzy", "Liczby", "Wideo", "Rejestracja i bilety"]);

    // Liczby na samą górę — klawiaturą (spacja, strzałki, spacja).
    const handle = page.getByRole("button", { name: "Przeciągnij, aby zmienić kolejność: Liczby" });
    await handle.focus();
    await page.keyboard.press("Space");
    await page.waitForTimeout(200);
    for (let i = 0; i < 4; i++) {
      await page.keyboard.press("ArrowUp");
      await page.waitForTimeout(200);
    }
    await page.keyboard.press("Space");
    await expect.poll(() => rowNames(page)).toEqual(["Liczby", "O wydarzeniu", "Prelegenci", "Agenda", "Partnerzy", "Wideo", "Rejestracja i bilety"]);

    // Rejestracji nie da się ukryć; agendę tak.
    await expect(page.getByLabel("Widoczna na stronie: Rejestracja i bilety")).toHaveCount(0);
    await page.getByLabel("Widoczna na stronie: Agenda").uncheck({ force: true });
    // Zapis w bazie (po zapisie kolejności — panel wysyła zmiany po kolei).
    await expect
      .poll(async () => {
        const { data } = await admin().from("event_sections").select("enabled").eq("event_id", event.id).eq("type", "blok_agenda");
        return data;
      })
      .toEqual([{ enabled: false }]);
    await expect(page.getByLabel("Widoczna na stronie: Agenda")).not.toBeChecked();

    await page.reload();
    expect(await rowNames(page)).toEqual(["Liczby", "O wydarzeniu", "Prelegenci", "Agenda", "Partnerzy", "Wideo", "Rejestracja i bilety"]);
    await expect(page.getByLabel("Widoczna na stronie: Agenda")).not.toBeChecked();
  });

  test("strona publiczna: liczby nad rejestracją i wideo bez ciasteczek, bez agendy", async ({ page }) => {
    await page.goto(`/e/${event.slug}`);
    await expect(page.getByText("300+")).toBeVisible();
    await expect(page.locator("#agenda")).toHaveCount(0);
    await expect(page.getByRole("navigation", { name: "Sekcje strony" }).getByText("Agenda")).toHaveCount(0);
    const video = page.locator('iframe[src^="https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ"]');
    await expect(video).toHaveCount(1);

    // Kolejność w dokumencie: liczby → wideo → rejestracja.
    const order = await page.evaluate(() => {
      const top = (el: Element | null) => (el ? el.getBoundingClientRect().top + window.scrollY : -1);
      return {
        liczby: top(document.evaluate("//dd[text()='300+']", document, null, 9, null).singleNodeValue as Element),
        wideo: top(document.querySelector("iframe")),
        rejestracja: top(document.querySelector("#register")),
      };
    });
    expect(order.liczby).toBeGreaterThan(0);
    expect(order.liczby).toBeLessThan(order.wideo);
    expect(order.wideo).toBeLessThan(order.rejestracja);
  });
});
