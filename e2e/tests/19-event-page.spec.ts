import { expect, test } from "@playwright/test";
import { admin, loginWithMagicLink, state } from "../helpers";

// Strona wydarzenia budowana przez organizatora: kolor akcentu i logo na stronie publicznej,
// stopka prawna, przełącznik rejestracji w Ustawieniach i strona przy zamkniętej rejestracji,
// galeria w kreatorze sekcji (zdjęcie wgrane po otwarciu okna nie znika po zapisie nagłówka,
// usunięcie sekcji sprząta pliki).
//
// Plik jest niezależny od innych: własne logowanie i własne wydarzenia w organizacji E2E.

test.describe.configure({ mode: "serial" });

const ORGANIZER_STATE = "e2e/.organizer-19.json";
const NO_SESSION = { storageState: { cookies: [], origins: [] } };
const RUN = Date.now().toString(36);
// 1×1 px PNG.
const PNG_1PX = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==",
  "base64",
);

type Ev = { id: string; slug: string; name: string };
let orgId = "";

function at(daysFromNow: number, hour: number) {
  const d = new Date();
  d.setUTCDate(d.getUTCDate() + daysFromNow);
  d.setUTCHours(hour, 0, 0, 0);
  return d.toISOString();
}

async function organizationId(): Promise<string> {
  if (orgId) return orgId;
  const { data, error } = await admin().from("organizations").select("id").eq("slug", "e2e-org").single();
  if (error || !data) throw new Error(`[19] organizacja E2E: ${error?.message ?? "brak"}`);
  orgId = data.id;
  return orgId;
}

async function createEvent(key: string, extra: Record<string, unknown> = {}): Promise<Ev> {
  const { data, error } = await admin()
    .from("events")
    .insert({
      organization_id: await organizationId(),
      slug: `e2e-19-${key}-${RUN}`,
      name: `E2E19 ${key} ${RUN}`,
      status: "published",
      requires_approval: false,
      timezone: "Europe/Warsaw",
      starts_at: at(12, 8),
      ends_at: at(12, 16),
      location: "Łódź, Hala Expo",
      ...extra,
    })
    .select("id, slug, name")
    .single();
  if (error || !data) throw new Error(`[19] wydarzenie ${key}: ${error?.message ?? "brak"}`);
  return data as Ev;
}

async function eventRow(id: string) {
  const { data } = await admin().from("events").select("registration_open, primary_color").eq("id", id).single();
  return data as { registration_open: boolean; primary_color: string | null };
}

/** Wartość tokenu CSS --primary widziana przez główną treść strony. */
async function primaryToken(page: import("@playwright/test").Page): Promise<string> {
  return page.locator("main").first().evaluate((el) => getComputedStyle(el).getPropertyValue("--primary").trim().toLowerCase());
}

test("logowanie organizatora (sesja dla testów strony wydarzenia)", async ({ page }) => {
  await organizationId();
  await loginWithMagicLink(page, "/login", state().organizerEmail);
  await expect(page).toHaveURL(/\/admin/);
  await page.context().storageState({ path: ORGANIZER_STATE });
});

// ─── Wygląd strony publicznej ───────────────────────────────────────────────

test("kolor akcentu i logo organizatora są na stronie wydarzenia, stopka ma linki prawne", async ({ browser }) => {
  const ev = await createEvent("kolor", {
    primary_color: "#0e766b",
    logo_url: "https://example.com/logo-e2e.png",
  });
  const ctx = await browser.newContext(NO_SESSION);
  const page = await ctx.newPage();
  await page.goto(`/e/${ev.slug}`);
  await expect(page.getByRole("heading", { level: 1, name: ev.name })).toBeVisible();
  expect(await primaryToken(page)).toBe("#0e766b");
  await expect(page.getByAltText(`Logo ${ev.name}`)).toHaveAttribute("src", "https://example.com/logo-e2e.png");
  await expect(page.getByRole("link", { name: "Polityka prywatności" })).toHaveAttribute("href", "/privacy");
  await expect(page.getByRole("link", { name: "Regulamin" })).toBeVisible();
  await ctx.close();
});

test("logo organizatora prowadzi uczestnika od rejestracji przez powitanie do panelu", async ({ browser }) => {
  const logo = "https://example.com/logo-e2e-panel.png";
  const ev = await createEvent("logo-panel", { logo_url: logo, primary_color: "#0e766b" });
  const ctx = await browser.newContext(NO_SESSION);
  const page = await ctx.newPage();
  const logoImg = page.getByAltText(`Logo ${ev.name}`);

  // Wejście prosto na formularz (np. z przycisku na stronie organizatora).
  await page.goto(`/e/${ev.slug}/register`);
  await expect(logoImg).toHaveAttribute("src", logo);
  await page.locator("#first_name").fill("Lena");
  await page.locator("#last_name").fill("Logowa");
  await page.locator("#email").fill(`lena.logo.${RUN}@e2e.test`);
  await page.locator("#gdpr_consent").click();
  await page.getByRole("button", { name: "Zarejestruj się" }).click();

  await expect(page).toHaveURL(/\/welcome/);
  await expect(page.getByText("Zarejestrowano!")).toBeVisible();
  await expect(logoImg).toHaveAttribute("src", logo);
  expect(await primaryToken(page)).toBe("#0e766b");

  // Panel uczestnika (ta sama przeglądarka ma już sesję po rejestracji).
  await page.goto(`/e/${ev.slug}`);
  await expect(page.getByText(/Cześć, Lena/)).toBeVisible();
  await expect(logoImg).toHaveAttribute("src", logo);
  await ctx.close();
});

test("dawny domyślny czarny kolor nie zmienia wyglądu strony", async ({ browser }) => {
  const ev = await createEvent("czarny", { primary_color: "#000000" });
  const ctx = await browser.newContext(NO_SESSION);
  const page = await ctx.newPage();
  await page.goto(`/e/${ev.slug}`);
  await expect(page.getByRole("heading", { level: 1, name: ev.name })).toBeVisible();
  expect(await primaryToken(page)).toBe("#5146e5");
  await ctx.close();
});

// ─── Ustawienia: rejestracja i kolor ────────────────────────────────────────

test.describe("panel organizatora", () => {
  test.use({ storageState: ORGANIZER_STATE });

  test("przełącznik „Rejestracja otwarta” i kolor akcentu zapisują się w Ustawieniach", async ({ page }) => {
    const ev = await createEvent("ustawienia");
    await page.goto(`/admin/events/${ev.id}`);
    const toggle = page.getByRole("checkbox", { name: "Rejestracja otwarta" });
    await expect(toggle).toBeChecked();
    await toggle.click();
    await page.getByRole("button", { name: "Zapisz zmiany" }).click();
    await expect(page.getByText("Zapisano zmiany.")).toBeVisible();
    expect((await eventRow(ev.id)).registration_open).toBe(false);

    // Bez przeładowania strony: React resetuje formularz po zapisie, a stan pola nie może wrócić
    // do wartości z chwili otwarcia (inaczej „Zapisz kolor” po cichu otworzyłby rejestrację).
    await expect(toggle).not.toBeChecked();
    await page.getByRole("tab", { name: "Branding" }).click();
    const color = page.locator("#primary_color");
    // Bez własnego koloru pole pokazuje kolor Eventro, nie czarny.
    await expect(color).toHaveValue("#5146e5");
    await color.fill("#ff6b5e");
    await page.getByRole("button", { name: "Zapisz kolor" }).click();
    // Komunikat z poprzedniego zapisu może jeszcze wisieć — czekamy na bazę.
    await expect.poll(async () => (await eventRow(ev.id)).primary_color, { timeout: 15_000 }).toBe("#ff6b5e");
    // Zamknięcie rejestracji z poprzedniego zapisu zostaje, mimo że formularz nie był przeładowany.
    expect((await eventRow(ev.id)).registration_open).toBe(false);
  });

  test("zdjęcie wgrane po otwarciu okna galerii zostaje po zapisie nagłówka; usunięcie sekcji sprząta pliki", async ({ page }) => {
    const ev = await createEvent("galeria");
    const { data: sec, error } = await admin()
      .from("event_sections")
      .insert({ event_id: ev.id, type: "galeria", position: 0, enabled: true, content: { heading: "Stara galeria", images: [] } })
      .select("id")
      .single();
    if (error || !sec) throw new Error(`[19] sekcja galerii: ${error?.message}`);

    await page.goto(`/admin/events/${ev.id}/content?tab=strona`);
    await page.getByRole("button", { name: "Edytuj sekcję" }).click();
    const dialog = page.getByRole("dialog");
    await expect(dialog.getByText("Zdjęcia (0)")).toBeVisible();
    await dialog.locator("input[type=file]").setInputFiles({ name: "zdjecie.png", mimeType: "image/png", buffer: PNG_1PX });
    await expect(dialog.getByText("Zdjęcia (1)")).toBeVisible({ timeout: 15_000 });

    await dialog.getByPlaceholder("np. Galeria").fill("Nowa galeria");
    await dialog.getByRole("button", { name: "Zapisz" }).click();
    await expect(dialog).toBeHidden();

    const { data: saved } = await admin().from("event_sections").select("content").eq("id", sec.id).single();
    const content = saved!.content as { heading: string; images: { storage_path: string }[] };
    expect(content.heading).toBe("Nowa galeria");
    expect(content.images).toHaveLength(1);
    const prefix = `${ev.id}/${sec.id}`;
    const { data: before } = await admin().storage.from("event-sections").list(prefix);
    expect(before ?? []).toHaveLength(1);

    await page.getByRole("button", { name: "Usuń sekcję" }).click();
    await page.getByRole("alertdialog").getByRole("button", { name: "Usuń" }).click();
    await expect(page.getByText("Brak dodanych sekcji.", { exact: false })).toBeVisible();
    await expect(async () => {
      const { data: after } = await admin().storage.from("event-sections").list(prefix);
      expect(after ?? []).toHaveLength(0);
    }).toPass({ timeout: 10_000 });
  });
});

// ─── Zamknięta rejestracja ──────────────────────────────────────────────────

test("zamknięta rejestracja: strona z agendą zostaje, zapisy są zablokowane", async ({ browser }) => {
  const ev = await createEvent("zamknieta", { registration_open: false });
  await admin().from("sessions").insert({
    event_id: ev.id,
    title: `Sesja otwierająca ${RUN}`,
    starts_at: at(12, 9),
    ends_at: at(12, 10),
  });

  const ctx = await browser.newContext(NO_SESSION);
  const page = await ctx.newPage();
  await page.goto(`/e/${ev.slug}`);
  await expect(page.getByRole("heading", { level: 1, name: ev.name })).toBeVisible();
  await expect(page.getByText(`Sesja otwierająca ${RUN}`)).toBeVisible();
  await expect(page.getByRole("button", { name: "Rejestracja zamknięta" })).toBeDisabled();
  await expect(page.locator("#register").getByText("Rejestracja na to wydarzenie jest obecnie zamknięta.")).toBeVisible();
  await expect(page.getByRole("link", { name: "Zarejestruj się" })).toHaveCount(0);

  // Formularz rejestracji nadal blokuje zapis.
  await page.goto(`/e/${ev.slug}/register`);
  await expect(page.locator("input[name=email]")).toHaveCount(0);
  await ctx.close();
});

test("szkic bez podglądu nadal pokazuje tylko komunikat", async ({ browser }) => {
  const ev = await createEvent("szkic", { status: "draft" });
  const ctx = await browser.newContext(NO_SESSION);
  const page = await ctx.newPage();
  await page.goto(`/e/${ev.slug}`);
  await expect(page.getByText("Wydarzenie nie zostało jeszcze opublikowane.")).toBeVisible();
  await expect(page.getByRole("heading", { level: 1 })).toHaveCount(0);
  await ctx.close();
});
