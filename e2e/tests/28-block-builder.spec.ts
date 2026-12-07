import { expect, test } from "@playwright/test";
import { admin, loginWithMagicLink, state } from "../helpers";

// Sekcja „Własny układ”: kolumny z dowolnymi blokami (nagłówek, tekst, przycisk, zdjęcie, film,
// odstęp) — edytor w panelu, walidacja, strona publiczna, zmiana układu i sprzątanie zdjęć.

test.describe.configure({ mode: "serial" });

const PNG_1PX = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==",
  "base64",
);
const ORGANIZER_STATE = "e2e/.organizer-28.json";
const RUN = Date.now().toString(36);
let event = { id: "", slug: "" };

const blokiRow = async () => {
  const { data } = await admin().from("event_sections").select("id, content").eq("event_id", event.id).eq("type", "bloki").single();
  return data as { id: string; content: { layout: string; columns: { kind: string; storage_path?: string }[][]; images: { storage_path: string }[] } };
};

test("przygotowanie: wydarzenie i logowanie", async ({ page }) => {
  const db = admin();
  const { data: open } = await db.from("events").select("organization_id, starts_at, ends_at").eq("id", state().events.open.id).single();
  const { data: created } = await db
    .from("events")
    .insert({
      organization_id: open!.organization_id,
      name: `E2E Bloki ${RUN}`,
      slug: `e2e-bloki-${RUN}`,
      status: "published",
      timezone: "Europe/Warsaw",
      starts_at: open!.starts_at,
      ends_at: open!.ends_at,
    })
    .select("id, slug")
    .single();
  event = created!;
  await loginWithMagicLink(page, "/login", state().organizerEmail);
  await expect(page).toHaveURL(/\/admin/);
  await page.context().storageState({ path: ORGANIZER_STATE });
});

test.describe("organizator", () => {
  test.use({ storageState: ORGANIZER_STATE });

  test("układa dwie kolumny: nagłówek, tekst i przycisk obok zdjęcia", async ({ page }) => {
    await page.goto(`/admin/events/${event.id}/content?tab=strona`);
    await page.getByRole("button", { name: "Dodaj sekcję" }).click();
    await page.getByRole("button", { name: /^Własny układ/ }).click();
    await page.getByRole("button", { name: "Edytuj sekcję: Własny układ" }).click();
    const dialog = page.getByRole("dialog");

    await dialog.getByLabel("Nagłówek sekcji (opcjonalnie)").fill("Dlaczego warto przyjść");
    await expect(dialog.getByLabel("Układ kolumn")).toHaveValue("2");

    const left = dialog.getByRole("group", { name: "Dodaj blok: lewa kolumna" });
    const right = dialog.getByRole("group", { name: "Dodaj blok: prawa kolumna" });
    await left.getByRole("button", { name: "Nagłówek" }).click();
    await dialog.getByLabel("Treść nagłówka").fill("Trzy dni, dwie sceny");
    await dialog.getByLabel("Rozmiar nagłówka").selectOption("duzy");
    await left.getByRole("button", { name: "Tekst" }).click();
    await dialog.getByLabel("Treść (Markdown)").fill("Spotkaj **300 osób** z branży.");
    await left.getByRole("button", { name: "Przycisk" }).click();
    await dialog.getByLabel("Napis na przycisku").fill("Kup bilet");
    await dialog.getByLabel("Adres przycisku").fill("javascript:alert(1)");

    await right.getByRole("button", { name: "Zdjęcie" }).click();
    await dialog.locator('input[type=file][aria-label="Wgraj zdjęcie"]').setInputFiles({ name: "sala.png", mimeType: "image/png", buffer: PNG_1PX });
    await expect(dialog.getByRole("button", { name: "Zmień zdjęcie" })).toBeVisible();
    await dialog.getByLabel("Opis zdjęcia").fill("Sala główna");

    // Niebezpieczny adres przycisku — zapis odrzucony z komunikatem.
    await dialog.getByRole("button", { name: "Zapisz" }).click();
    await expect(dialog.getByRole("alert")).toContainText("poprawny adres");
    await dialog.getByLabel("Adres przycisku").fill("https://example.com/bilety");
    await dialog.getByRole("button", { name: "Zapisz" }).click();
    await expect(page.getByRole("dialog")).toHaveCount(0);

    const row = await blokiRow();
    expect(row.content.layout).toBe("2");
    expect(row.content.columns[0].map((b) => b.kind)).toEqual(["naglowek", "tekst", "przycisk"]);
    expect(row.content.columns[1].map((b) => b.kind)).toEqual(["obraz"]);
    expect(row.content.images).toHaveLength(1);
    expect(row.content.columns[1][0].storage_path).toBe(row.content.images[0].storage_path);
  });

  test("strona publiczna: kolumny obok siebie na komputerze, jedna pod drugą na telefonie", async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto(`/e/${event.slug}`);
    const section = page.locator("[data-section-bloki]");
    await expect(section.getByRole("heading", { level: 2, name: "Dlaczego warto przyjść" })).toBeVisible();
    await expect(section.getByRole("heading", { level: 3, name: "Trzy dni, dwie sceny" })).toBeVisible();
    await expect(section.locator("strong", { hasText: "300 osób" })).toBeVisible();
    const button = section.getByRole("link", { name: "Kup bilet" });
    await expect(button).toHaveAttribute("href", "https://example.com/bilety");
    await expect(button).toHaveAttribute("rel", /noopener/);
    const image = section.getByRole("img", { name: "Sala główna" });
    await expect(image).toBeVisible();

    const side = async () => {
      const h = await section.getByRole("heading", { level: 3 }).boundingBox();
      const i = await image.boundingBox();
      return { headingRight: h!.x + h!.width, imageLeft: i!.x, headingTop: h!.y, imageTop: i!.y };
    };
    const desktop = await side();
    expect(desktop.imageLeft).toBeGreaterThan(desktop.headingRight - 1);

    await page.setViewportSize({ width: 390, height: 844 });
    const mobile = await side();
    expect(mobile.imageTop).toBeGreaterThan(mobile.headingTop);
  });

  test("zmiana na jedną kolumnę zachowuje bloki; nowe zdjęcie zastępuje stare plik w puli", async ({ page }) => {
    const before = await blokiRow();
    const oldPath = before.content.images[0].storage_path;

    await page.goto(`/admin/events/${event.id}/content?tab=strona`);
    await page.getByRole("button", { name: "Edytuj sekcję: Własny układ" }).click();
    const dialog = page.getByRole("dialog");
    await dialog.getByLabel("Układ kolumn").selectOption("1");
    await expect(dialog.getByRole("group", { name: /^Dodaj blok/ })).toHaveCount(1);
    await expect(dialog.locator("[data-block-kind]")).toHaveCount(4);

    // Zdjęcie na górę (trzy razy wyżej) i podmiana pliku.
    for (let i = 0; i < 3; i++) await dialog.locator('[data-block-kind="obraz"]').getByRole("button", { name: "Przesuń wyżej" }).click();
    await expect(dialog.locator("[data-block-kind]").first()).toHaveAttribute("data-block-kind", "obraz");
    await dialog.locator('input[type=file][aria-label="Zmień zdjęcie"]').setInputFiles({ name: "nowa.png", mimeType: "image/png", buffer: PNG_1PX });
    await expect(dialog.getByRole("button", { name: "Zmień zdjęcie" })).toBeEnabled();
    await expect.poll(async () => (await blokiRow()).content.images.length).toBe(2);
    await dialog.getByRole("button", { name: "Zapisz" }).click();
    await expect(page.getByRole("dialog")).toHaveCount(0);

    const after = await blokiRow();
    expect(after.content.layout).toBe("1");
    expect(after.content.columns).toHaveLength(1);
    expect(after.content.columns[0].map((b) => b.kind)).toEqual(["obraz", "naglowek", "tekst", "przycisk"]);
    expect(after.content.images).toHaveLength(1);
    expect(after.content.images[0].storage_path).not.toBe(oldPath);

    // Stary plik usunięty z magazynu po zapisie.
    const folder = oldPath.split("/").slice(0, 2).join("/");
    await expect
      .poll(async () => {
        const { data } = await admin().storage.from("event-sections").list(folder);
        return (data ?? []).map((f) => `${folder}/${f.name}`);
      })
      .toEqual([after.content.images[0].storage_path]);
  });
  test("przeciąganie myszą do drugiej kolumny; lista z ikonami, cytat i mapa na stronie", async ({ page }) => {
    await page.setViewportSize({ width: 1400, height: 1500 });
    await page.goto(`/admin/events/${event.id}/content?tab=strona`);
    await page.getByRole("button", { name: "Edytuj sekcję: Własny układ" }).click();
    const dialog = page.getByRole("dialog");
    await dialog.getByLabel("Układ kolumn").selectOption("2");
    const right = dialog.locator("fieldset").filter({ has: page.getByText("Prawa kolumna", { exact: true }) });
    await expect(right.getByText(/Pusta kolumna/)).toBeVisible();

    // Zdjęcie z lewej kolumny przeciągnięte myszą (za uchwyt) do pustej prawej.
    const handle = dialog.getByRole("button", { name: /^Przeciągnij blok: zdjęcie/ });
    await handle.scrollIntoViewIfNeeded();
    const from = (await handle.boundingBox())!;
    const to = (await right.getByText(/Pusta kolumna/).boundingBox())!;
    await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
    await page.mouse.down();
    await page.mouse.move(from.x + 20, from.y + 20, { steps: 5 });
    await page.mouse.move(to.x + to.width / 2, to.y + to.height / 2, { steps: 20 });
    await expect(right.locator("[data-drop-target]")).toHaveCount(1);
    await page.mouse.up();
    await expect(right.locator('[data-block-kind="obraz"]')).toHaveCount(1);

    const leftAdd = dialog.getByRole("group", { name: "Dodaj blok: lewa kolumna" });
    const rightAdd = dialog.getByRole("group", { name: "Dodaj blok: prawa kolumna" });
    await leftAdd.getByRole("button", { name: "Lista z ikonami" }).click();
    await dialog.getByLabel("Punkty listy").fill("Warsztaty w małych grupach\nNetworking przy kawie");
    await dialog.getByLabel("Ikona przy punktach").selectOption("star");
    await rightAdd.getByRole("button", { name: "Cytat" }).click();
    await dialog.getByLabel("Treść cytatu").fill("Najlepszy dzień w roku dla naszego zespołu.");
    await dialog.getByLabel("Autor cytatu").fill("Anna Nowak");
    await rightAdd.getByRole("button", { name: "Mapa" }).click();
    await dialog.getByLabel("Adres na mapie").fill("Targowa 1, Łódź");
    await dialog.getByLabel("Nazwa miejsca").fill("EC1");
    await dialog.getByRole("button", { name: "Zapisz" }).click();
    await expect(page.getByRole("dialog")).toHaveCount(0);

    const row = await blokiRow();
    expect(row.content.layout).toBe("2");
    expect(row.content.columns[0].map((b) => b.kind)).toEqual(["naglowek", "tekst", "przycisk", "lista"]);
    expect(row.content.columns[1].map((b) => b.kind)).toEqual(["obraz", "cytat", "mapa"]);

    await page.goto(`/e/${event.slug}`);
    const section = page.locator("[data-section-bloki]");
    await expect(section.getByText("Networking przy kawie")).toBeVisible();
    await expect(section.locator("blockquote")).toHaveText("Najlepszy dzień w roku dla naszego zespołu.");
    await expect(section.getByText("Anna Nowak")).toBeVisible();
    await expect(section.locator("iframe")).toHaveCount(0);
    await section.getByRole("button", { name: "Pokaż mapę: EC1" }).click();
    await expect(section.locator('iframe[src^="https://www.google.com/maps?q=Targowa"]')).toHaveCount(1);
    await expect(section.getByRole("link", { name: /Otwórz w Mapach Google/ })).toHaveAttribute("href", /maps\/search/);
  });
});
