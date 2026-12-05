import { expect, test } from "@playwright/test";
import sharp from "sharp";
import { admin, loginWithMagicLink, state } from "../helpers";

// Styl strony wydarzenia (Branding → Styl strony) i elementy stron w stylu konferencyjnym:
// jasny nagłówek z banerem obok, wyróżnione słowo i znaczek, nadtytuły i *akcenty* w nagłówkach,
// pasek najważniejszych informacji, karty z etykietą, okładka filmu, rejestracja obok tekstu.

test.describe.configure({ mode: "serial" });

const ORGANIZER_STATE = "e2e/.organizer-29.json";
const RUN = Date.now().toString(36);
let event = { id: "", slug: "" };

async function banner(): Promise<string> {
  const svg =
    '<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="1200"><defs><radialGradient id="g" cx=".5" cy=".45" r=".7"><stop offset="0" stop-color="#ede9fe"/><stop offset="1" stop-color="#f5f7ff"/></radialGradient></defs><rect width="1200" height="1200" fill="url(#g)"/><circle cx="600" cy="600" r="330" fill="none" stroke="#c7d2fe" stroke-width="6"/><circle cx="600" cy="600" r="150" fill="#e0e7ff"/><circle cx="330" cy="430" r="110" fill="#f9a8d4"/><circle cx="880" cy="440" r="100" fill="#a5b4fc"/><circle cx="640" cy="900" r="105" fill="#312e81"/></svg>';
  const png = await sharp(Buffer.from(svg)).png().toBuffer();
  const path = `e2e-29/${RUN}-banner.png`;
  const db = admin();
  const { error } = await db.storage.from("event-sections").upload(path, png, { contentType: "image/png", upsert: true });
  if (error) throw new Error(`[29] baner: ${error.message}`);
  return db.storage.from("event-sections").getPublicUrl(path).data.publicUrl;
}

test("przygotowanie: wydarzenie w stylu konferencyjnym i logowanie", async ({ page }) => {
  const db = admin();
  const { data: open } = await db.from("events").select("organization_id").eq("id", state().events.open.id).single();
  const start = new Date(Date.now() + 90 * 86_400_000);
  start.setUTCHours(8, 0, 0, 0);
  const { data: created, error } = await db
    .from("events")
    .insert({
      organization_id: open!.organization_id,
      name: `HR Mindfulness Day ${RUN}`,
      slug: `e2e-styl-${RUN}`,
      status: "published",
      timezone: "Europe/Warsaw",
      starts_at: start.toISOString(),
      ends_at: new Date(start.getTime() + 8 * 3_600_000).toISOString(),
      location: "Warszawa",
      primary_color: "#3730a3",
      banner_url: await banner(),
      page_style: {
        font: "elegancki",
        buttons: "pigulki",
        cards: "miekkie",
        hero: "jasny",
        hero_accent: "Mindfulness",
        hero_badge: "Wyłącznie na zaproszenie",
      },
    })
    .select("id, slug")
    .single();
  if (error) throw new Error(`[29] wydarzenie: ${error.message}`);
  event = created!;

  const rows: { type: string; content: Record<string, unknown> }[] = [
    {
      type: "fakty",
      content: {
        items: [
          { label: "Termin", value: "5 marca 2027" },
          { label: "Formuła", value: "Warsztaty od kobiet dla kobiet" },
          { label: "Liczba", value: "Do 100 uczestniczek" },
          { label: "Miejsce", value: "Centrum Warszawy" },
        ],
      },
    },
    {
      type: "bloki",
      content: {
        layout: "1-2",
        columns: [
          [{ kind: "naglowek", text: "Zatrzymaj się. *Poczuj.* Zainspiruj.", size: "duzy" }],
          [{ kind: "tekst", text: "HR Mindfulness Day to całodniowe spotkanie liderek HR, które chcą zadbać o siebie i swoje zespoły.\n\nLiczba miejsc jest celowo ograniczona — zaproszenia wysyłamy indywidualnie." }],
        ],
        images: [],
        style: { background: "brak", width: "normalna", align: "lewo", eyebrow: "O wydarzeniu" },
      },
    },
    {
      type: "highlights",
      content: {
        items: [
          { title: "Od kobiet dla kobiet", text: "Spotkanie prowadzone przez praktyczki HR.", icon: "heart" },
          { title: "Niewielka grupa", text: "Do 100 osób — czas na rozmowy, nie tylko słuchanie.", icon: "users" },
          { title: "Wyłącznie na zaproszenie", text: "Każde zgłoszenie weryfikujemy indywidualnie.", icon: "shield" },
        ],
      },
    },
    {
      type: "highlights",
      content: {
        heading: "Program w przygotowaniu. *Szczegóły wkrótce.*",
        items: [
          { title: "Program dnia", text: "Warsztaty, rozmowy i chwila oddechu.", badge: "Wkrótce", icon: "clock" },
          { title: "Prelegentki i prelegenci", text: "Ogłosimy ich w styczniu.", badge: "Wkrótce", icon: "star" },
          { title: "Miejsce", text: "Centrum Warszawy.", badge: "Potwierdzone", icon: "globe" },
        ],
        style: { background: "szare", width: "normalna", align: "lewo", eyebrow: "Program i prelegenci" },
      },
    },
    {
      type: "liczby",
      content: {
        heading: "6 marca 2026: 100 liderek HR *w jednej sali.*",
        items: [
          { value: "100", label: "liderek HR w jednej sali" },
          { value: "0 zł", label: "udział dla zaproszonych" },
        ],
        style: { background: "brak", width: "normalna", align: "lewo", eyebrow: "Edycja 2026" },
      },
    },
    {
      type: "wideo",
      content: { url: "https://youtu.be/dQw4w9WgXcQ", cover_title: "Film z edycji 2026", cover_subtitle: "Zobacz, jak było rok temu" },
    },
  ];
  const builtins = ["blok_opis", "blok_prelegenci", "blok_agenda", "blok_partnerzy"];
  const { error: secError } = await db.from("event_sections").insert([
    ...rows.map((r, i) => ({ event_id: event.id, type: r.type, position: i, enabled: true, content: r.content })),
    ...builtins.map((type, i) => ({ event_id: event.id, type, position: rows.length + i, enabled: true, content: {} })),
    {
      event_id: event.id,
      type: "blok_rejestracja",
      position: rows.length + builtins.length,
      enabled: true,
      content: {
        style: { background: "brak", width: "normalna", align: "lewo", eyebrow: "Zaproszenie" },
        intro: {
          heading: "Jak otrzymać *zaproszenie*?",
          body: "Udział jest bezpłatny, ale liczba miejsc ograniczona.\n\n1. Wypełnij formularz obok.\n2. Sprawdzimy zgłoszenie i potwierdzimy miejsce mailem.\n3. Przed wydarzeniem dostaniesz bilet z kodem QR.",
          form_title: "Poproś o zaproszenie",
        },
      },
    },
  ]);
  if (secError) throw new Error(`[29] sekcje: ${secError.message}`);

  await loginWithMagicLink(page, "/login", state().organizerEmail);
  await expect(page).toHaveURL(/\/admin/);
  await page.context().storageState({ path: ORGANIZER_STATE });
});

test("strona: jasny nagłówek z wyróżnionym słowem, znaczek, styl i nadtytuły", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto(`/e/${event.slug}`);
  const h1 = page.getByRole("heading", { level: 1 });
  await expect(h1.locator("em.accent-word")).toHaveText("Mindfulness");
  await expect(page.getByText("Wyłącznie na zaproszenie", { exact: true }).first()).toBeVisible();

  // Styl strony na opakowaniu, lekki krój nagłówka i owalne przyciski.
  const wrapper = page.locator("[data-page-font]").first();
  await expect(wrapper).toHaveAttribute("data-page-font", "elegancki");
  expect(await h1.evaluate((el) => getComputedStyle(el).fontWeight)).toBe("300");
  const radius = await page.getByRole("link", { name: /Zarejestruj się/ }).first().evaluate((el) => getComputedStyle(el).borderRadius);
  expect(parseFloat(radius)).toBeGreaterThan(100);

  // Baner obok tytułu (nie nad nim).
  const hBox = await h1.boundingBox();
  const bannerBox = await page.locator("main img").first().boundingBox();
  expect(bannerBox!.x).toBeGreaterThan(hBox!.x + hBox!.width - 5);

  // Pasek informacji, nadtytuł i akcent w nagłówku sekcji, etykieta na karcie.
  const facts = page.locator("[data-fakty]");
  await expect(facts.getByText("Termin")).toBeVisible();
  await expect(facts.getByText("Do 100 uczestniczek")).toBeVisible();
  await expect(page.getByText("O wydarzeniu", { exact: true })).toBeVisible();
  await expect(page.locator("em.accent-word", { hasText: "Poczuj." })).toBeVisible();
  await expect(page.locator("em.accent-word", { hasText: "Szczegóły wkrótce." })).toBeVisible();
  await expect(page.getByText("Wkrótce", { exact: true }).first()).toBeVisible();
});

test("okładka filmu: odtwarzacz dopiero po kliknięciu", async ({ page }) => {
  await page.goto(`/e/${event.slug}`);
  await expect(page.locator("iframe")).toHaveCount(0);
  await page.getByRole("button", { name: "Odtwórz film: Film z edycji 2026" }).click();
  await expect(page.locator('iframe[src^="https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ?autoplay=1"]')).toHaveCount(1);
});

test("rejestracja obok tekstu: kroki z numerami i formularz na stronie", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto(`/e/${event.slug}`);
  const register = page.locator("#register");
  await expect(register.getByRole("heading", { name: "Jak otrzymać zaproszenie?" })).toBeVisible();
  await expect(register.locator(".event-markdown ol > li")).toHaveCount(3);
  await expect(register.getByText("Poproś o zaproszenie")).toBeVisible();

  const email = `zaproszenie-${RUN}@e2e.test`;
  await register.getByLabel(/Imi/).fill("Anna");
  await register.getByLabel(/Nazwisko/).fill("Kowalska");
  await register.getByLabel(/e-mail/i).fill(email);
  await register.getByRole("checkbox").first().click();
  await register.getByRole("button", { name: /Zarejestruj/ }).click();
  await expect(page).toHaveURL(/welcome/);
  const { data } = await admin().from("attendees").select("first_name").eq("email", email).eq("event_id", event.id).single();
  expect(data?.first_name).toBe("Anna");
});

test.describe("organizator", () => {
  test.use({ storageState: ORGANIZER_STATE });

  test("Branding → Styl strony: zapis klasycznego kroju i nagłówka na kolorze", async ({ page }) => {
    await page.goto(`/admin/events/${event.id}/settings?tab=branding`);
    await page.getByLabel("Krój nagłówków").selectOption("klasyczny");
    await page.getByLabel("Nagłówek strony").selectOption("kolor");
    await page.getByLabel("Wyróżnione słowo w nazwie (opcjonalnie)").fill("Brak takiego");
    await expect(page.getByText("Tego słowa nie ma w nazwie wydarzenia.")).toBeVisible();
    await page.getByLabel("Wyróżnione słowo w nazwie (opcjonalnie)").fill("Day");
    await page.getByRole("button", { name: "Zapisz styl strony" }).click();
    await expect(page.getByText("Styl strony zapisany.")).toBeVisible();
    const { data } = await admin().from("events").select("page_style").eq("id", event.id).single();
    expect(data!.page_style).toMatchObject({ font: "klasyczny", hero: "kolor", hero_accent: "Day", buttons: "pigulki" });

    await page.goto(`/e/${event.slug}`);
    const h1 = page.getByRole("heading", { level: 1 });
    await expect(h1.locator("em")).toHaveText("Day");
    expect(await h1.evaluate((el) => getComputedStyle(el).fontFamily)).toMatch(/Fraunces/i);
  });

  test("podgląd na żywo: edycja sekcji i wygląd zmieniają podgląd przed zapisem", async ({ page }) => {
    await page.setViewportSize({ width: 1400, height: 900 });
    await page.goto(`/admin/events/${event.id}/content?tab=strona`);
    await page.getByRole("button", { name: "Dodaj sekcję" }).click();
    await page.getByRole("button", { name: /^Opis/ }).click();
    await page.getByRole("button", { name: "Edytuj sekcję: Opis" }).click();
    const dialog = page.getByRole("dialog");
    const preview = dialog.locator("[data-live-preview]");
    await expect(preview.getByText("Uzupełnij treść")).toBeVisible();
    await dialog.getByLabel("Nagłówek (opcjonalnie)").fill("Dla kogo *jest* ten dzień");
    await dialog.getByLabel("Treść (Markdown)").fill("Dla liderek **HR** i zespołów.");
    // Markdown zamienia serwer z opóźnieniem — pogrubienie i akcent w nagłówku bez zapisu.
    await expect(preview.locator("strong", { hasText: "HR" })).toHaveCount(1);
    await expect(preview.locator("em.accent-word", { hasText: "jest" })).toHaveCount(1);
    const { data: before } = await admin().from("event_sections").select("content").eq("event_id", event.id).eq("type", "opis").single();
    expect((before!.content as { body?: string }).body ?? "").toBe("");
    await dialog.getByRole("button", { name: "Zapisz" }).click();
    await expect(page.getByRole("dialog")).toHaveCount(0);

    // Okno „Wygląd”: ciemne tło i nadtytuł widać w podglądzie od razu.
    await page.getByRole("button", { name: "Wygląd sekcji: Opis" }).click();
    const styleDialog = page.getByRole("dialog");
    await styleDialog.getByText("Ciemne", { exact: true }).click();
    await styleDialog.getByLabel("Nadtytuł (opcjonalnie)").fill("Dla kogo");
    const stylePreview = styleDialog.locator("[data-live-preview]");
    await expect(stylePreview.locator('[data-section-bg="ciemne"]')).toHaveCount(1);
    await expect(stylePreview.locator(".section-eyebrow")).toHaveText("Dla kogo");
    await expect(stylePreview.locator("strong", { hasText: "HR" })).toHaveCount(1);
  });

  test("tekst obok rejestracji: zmiana w panelu, a po usunięciu dawny układ", async ({ page }) => {
    await page.goto(`/admin/events/${event.id}/content?tab=strona`);
    await page.getByRole("button", { name: "Tekst obok rejestracji" }).click();
    const dialog = page.getByRole("dialog");
    await expect(dialog.getByLabel("Tytuł formularza (opcjonalnie)")).toHaveValue("Poproś o zaproszenie");
    await dialog.getByLabel("Nagłówek (opcjonalnie)").fill("Dołącz *do nas*");
    await dialog.getByRole("button", { name: "Zapisz" }).click();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await page.goto(`/e/${event.slug}`);
    await expect(page.locator("#register").getByRole("heading", { name: "Dołącz do nas" })).toBeVisible();

    await page.goto(`/admin/events/${event.id}/content?tab=strona`);
    await page.getByRole("button", { name: "Tekst obok rejestracji" }).click();
    await page.getByRole("dialog").getByRole("button", { name: "Usuń tekst" }).click();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await page.goto(`/e/${event.slug}`);
    await expect(page.locator("[data-register-intro]")).toHaveCount(0);
    await expect(page.locator("#register").getByRole("link", { name: "Zarejestruj się" })).toBeVisible();
  });
});
