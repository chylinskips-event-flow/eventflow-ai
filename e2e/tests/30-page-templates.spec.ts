import { expect, test } from "@playwright/test";
import { admin, loginWithMagicLink, state } from "../helpers";

// Szablony strony wydarzenia: styl, kolejność, sekcje z danych wydarzenia (widoczne) i przykładowe
// (ukryte, oznaczone), tekst obok rejestracji; zamiana szablonu z usunięciem obecnych sekcji.

test.describe.configure({ mode: "serial" });

const ORGANIZER_STATE = "e2e/.organizer-30.json";
const RUN = Date.now().toString(36);
let event = { id: "", slug: "" };

type Row = { id: string; type: string; enabled: boolean; position: number; content: Record<string, unknown> };
const rows = async (): Promise<Row[]> => {
  const { data } = await admin().from("event_sections").select("id, type, enabled, position, content").eq("event_id", event.id).order("position");
  return (data ?? []) as Row[];
};

test("przygotowanie: wydarzenie z miejscem i logowanie", async ({ page }) => {
  const db = admin();
  const { data: open } = await db.from("events").select("organization_id, starts_at, ends_at").eq("id", state().events.open.id).single();
  const { data: created } = await db
    .from("events")
    .insert({
      organization_id: open!.organization_id,
      name: `E2E Szablon ${RUN}`,
      slug: `e2e-szablon-${RUN}`,
      status: "published",
      timezone: "Europe/Warsaw",
      starts_at: open!.starts_at,
      ends_at: open!.ends_at,
      location: "Targowa 1, Łódź",
    })
    .select("id, slug")
    .single();
  event = created!;
  // Sekcja, która przy zamianie szablonu ma zniknąć.
  await db.from("event_sections").insert({ event_id: event.id, type: "opis", position: 0, enabled: true, content: { heading: "Stara sekcja", body: "Do usunięcia" } });
  await loginWithMagicLink(page, "/login", state().organizerEmail);
  await expect(page).toHaveURL(/\/admin/);
  await page.context().storageState({ path: ORGANIZER_STATE });
});

test.describe("organizator", () => {
  test.use({ storageState: ORGANIZER_STATE });

  test("szablon „Wydarzenie na zaproszenie”: styl, układ, przykłady ukryte, kroki rejestracji", async ({ page }) => {
    await page.goto(`/admin/events/${event.id}/content?tab=strona`);
    await page.getByRole("button", { name: "Szablony" }).click();
    const dialog = page.getByRole("dialog");
    await dialog.getByRole("radio", { name: /Wydarzenie na zaproszenie/ }).click();
    await expect(dialog.getByText("Znaczek: „Wyłącznie na zaproszenie”")).toBeVisible();
    await dialog.getByRole("button", { name: "Użyj szablonu „Wydarzenie na zaproszenie”" }).click();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(page.getByText(/sekcji z przykładowym tekstem jest ukrytych/)).toBeVisible();

    const { data: ev } = await admin().from("events").select("page_style").eq("id", event.id).single();
    expect(ev!.page_style).toMatchObject({ font: "elegancki", hero: "jasny", hero_badge: "Wyłącznie na zaproszenie" });

    const list = await rows();
    const types = list.map((r) => r.type);
    expect(types[0]).toBe("fakty");
    expect(types.indexOf("opis")).toBeLessThan(types.indexOf("blok_rejestracja")); // stara sekcja zostaje przed rejestracją
    expect(types[types.length - 1]).toBe("blok_rejestracja");
    const fakty = list.find((r) => r.type === "fakty")!;
    expect(fakty.enabled).toBe(true);
    expect(JSON.stringify(fakty.content)).toContain("Targowa 1, Łódź");
    const examples = list.filter((r) => r.content.template_example === true);
    expect(examples.map((r) => r.type).sort()).toEqual(["bloki", "highlights"]);
    expect(examples.every((r) => !r.enabled)).toBe(true);
    const reg = list.find((r) => r.type === "blok_rejestracja")!;
    expect(reg.content.intro).toMatchObject({ form_title: "Poproś o zaproszenie" });
    expect(String((reg.content.intro as { body: string }).body)).toContain("od razu mailem");

    // Lista w panelu: oznaczenie przykładowych sekcji.
    await page.reload();
    await expect(page.getByText("Przykład: uzupełnij i pokaż")).toHaveCount(2);

    // Strona publiczna: dane wydarzenia widoczne, przykłady nie.
    await page.goto(`/e/${event.slug}`);
    await expect(page.locator("[data-fakty]").getByText("Targowa 1, Łódź")).toBeVisible();
    await expect(page.getByText("Wyłącznie na zaproszenie").first()).toBeVisible();
    await expect(page.locator("#register").getByText("Poproś o zaproszenie")).toBeVisible();
    await expect(page.getByText("Spotkanie, na które")).toHaveCount(0);
  });

  test("zapis przykładowej sekcji w edytorze zdejmuje oznaczenie", async ({ page }) => {
    await page.goto(`/admin/events/${event.id}/content?tab=strona`);
    await page.getByRole("button", { name: "Edytuj sekcję: Dlaczego warto" }).click();
    const dialog = page.getByRole("dialog");
    await dialog.getByPlaceholder("Tytuł punktu").first().fill("Dla liderek HR");
    await dialog.getByRole("button", { name: "Zapisz" }).click();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(page.getByText("Przykład: uzupełnij i pokaż")).toHaveCount(1);
    const hl = (await rows()).find((r) => r.type === "highlights")!;
    expect(hl.content.template_example).toBeUndefined();
  });

  test("szablon „Konferencja” z usunięciem obecnych sekcji", async ({ page }) => {
    await page.goto(`/admin/events/${event.id}/content?tab=strona`);
    await page.getByRole("button", { name: "Szablony" }).click();
    const dialog = page.getByRole("dialog");
    await dialog.getByRole("radio", { name: /^Konferencja/ }).click();
    await dialog.getByRole("checkbox").check();
    await dialog.getByRole("button", { name: "Użyj szablonu „Konferencja”" }).click();
    await expect(page.getByRole("dialog")).toHaveCount(0);

    const list = await rows();
    const sectionTypes = list.filter((r) => !r.type.startsWith("blok_")).map((r) => r.type);
    expect(sectionTypes).toEqual(["fakty", "highlights", "odliczanie", "faq", "dojazd"]);
    expect(list.find((r) => r.type === "dojazd")!.enabled).toBe(true);
    expect(list.find((r) => r.type === "odliczanie")!.enabled).toBe(true);
    const { data: ev } = await admin().from("events").select("page_style").eq("id", event.id).single();
    expect(ev!.page_style).toMatchObject({ font: "nowoczesny", hero: "kolor" });
    expect((ev!.page_style as Record<string, unknown>).hero_badge).toBeUndefined();
  });
});
