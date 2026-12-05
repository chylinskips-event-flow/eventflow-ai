import { expect, test, type Page } from "@playwright/test";
import { admin, loginWithMagicLink, state } from "../helpers";

const PNG_1PX = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==",
  "base64",
);

// Układ strony wydarzenia: bloki stałe i sekcje na jednej liście (Strona wydarzenia → Sekcje strony),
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

  test("wygląd sekcji: szare tło, środek i pozycja w menu; wideo na zdjęciu (ciemny motyw)", async ({ page }) => {
    await page.goto(`/admin/events/${event.id}/content?tab=strona`);

    await page.getByRole("button", { name: "Wygląd sekcji: Liczby" }).click();
    let dialog = page.getByRole("dialog");
    await dialog.getByText("Szare", { exact: true }).click();
    await dialog.getByText("Do środka", { exact: true }).click();
    await dialog.getByLabel("Pokaż w menu strony").check();
    await dialog.getByLabel("Napis w menu").fill("W liczbach");
    await dialog.getByRole("button", { name: "Zapisz" }).click();
    await expect(dialog).toHaveCount(0);
    await expect(page.getByText("tło: szare · do środka · w menu: „W liczbach”")).toBeVisible();

    await page.getByRole("button", { name: "Wygląd sekcji: Wideo" }).click();
    dialog = page.getByRole("dialog");
    await dialog.getByText("Zdjęcie", { exact: true }).click();
    await expect(dialog.getByRole("button", { name: "Zapisz" })).toBeDisabled();
    await dialog.getByLabel("Zdjęcie tła").setInputFiles({ name: "tlo.png", mimeType: "image/png", buffer: PNG_1PX });
    await expect(dialog.getByRole("button", { name: "Zmień zdjęcie" })).toBeVisible({ timeout: 15_000 });
    await dialog.getByRole("button", { name: "Zapisz" }).click();
    await expect(dialog).toHaveCount(0);

    // Edycja treści nie kasuje wyglądu.
    await page.getByRole("button", { name: "Edytuj sekcję: Liczby" }).click();
    await page.getByRole("dialog").getByRole("button", { name: "Zapisz" }).click();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(page.getByText("tło: szare · do środka · w menu: „W liczbach”")).toBeVisible();

    await page.goto(`/e/${event.slug}`);
    const link = page.getByRole("navigation", { name: "Sekcje strony" }).getByRole("link", { name: "W liczbach" });
    await expect(link).toBeVisible();
    const href = await link.getAttribute("href");
    const frame = page.locator(`[data-section-frame]${href}`);
    await expect(frame).toHaveAttribute("data-section-bg", "szare");
    await expect(frame).toHaveAttribute("data-section-align", "srodek");
    await expect(frame.getByText("300+")).toBeVisible();
    const videoFrame = page.locator("[data-section-frame][data-section-bg=zdjecie]");
    await expect(videoFrame).toHaveClass(/\bdark\b/);
    await expect(videoFrame.locator("iframe")).toHaveCount(1);
  });

  test("wygląd bloku stałego: rejestracja na ciemnym tle i z własną nazwą w menu", async ({ page }) => {
    await page.goto(`/admin/events/${event.id}/content?tab=strona`);
    await page.getByRole("button", { name: "Wygląd sekcji: Rejestracja i bilety" }).click();
    const dialog = page.getByRole("dialog");
    await dialog.getByText("Ciemne", { exact: true }).click();
    await dialog.getByLabel("Nazwa w menu strony (opcjonalnie)").fill("Zapisy");
    await dialog.getByRole("button", { name: "Zapisz" }).click();
    await expect(dialog).toHaveCount(0);
    await expect(page.getByText("tło: ciemne · w menu: „Zapisy”")).toBeVisible();

    await page.goto(`/e/${event.slug}`);
    const nav = page.getByRole("navigation", { name: "Sekcje strony" });
    await expect(nav.getByRole("link", { name: "Zapisy" })).toHaveAttribute("href", "#register");
    await expect(nav.getByRole("link", { name: "Rejestracja" })).toHaveCount(0);
    const frame = page.locator("[data-section-frame][data-section-bg=ciemne]").filter({ has: page.locator("#register") });
    await expect(frame).toHaveClass(/\bdark\b/);
  });
});
