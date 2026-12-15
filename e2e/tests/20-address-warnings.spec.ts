import { expect, test } from "@playwright/test";
import { admin, loginWithMagicLink, state } from "../helpers";

// Zmiana adresu wydarzenia (stary adres przekierowuje na nowy z resztą ścieżki i parametrami,
// a inne wydarzenie nie zajmie dawnego adresu), ostrzeżenie o nieczytelnym kolorze akcentu,
// ostrzeżenie przed publikacją wydarzenia bez wymaganych kroków.
//
// Plik jest niezależny od innych: własne logowanie i własne wydarzenia w organizacji E2E.

test.describe.configure({ mode: "serial" });

const ORGANIZER_STATE = "e2e/.organizer-20.json";
const NO_SESSION = { storageState: { cookies: [], origins: [] } };
const RUN = Date.now().toString(36);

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
  if (error || !data) throw new Error(`[20] organizacja E2E: ${error?.message ?? "brak"}`);
  orgId = data.id;
  return orgId;
}

async function createEvent(key: string, extra: Record<string, unknown> = {}): Promise<Ev> {
  const { data, error } = await admin()
    .from("events")
    .insert({
      organization_id: await organizationId(),
      slug: `e2e-20-${key}-${RUN}`,
      name: `E2E20 ${key} ${RUN}`,
      status: "published",
      requires_approval: false,
      timezone: "Europe/Warsaw",
      starts_at: at(14, 8),
      ends_at: at(14, 16),
      location: "Łódź, Hala Expo",
      ...extra,
    })
    .select("id, slug, name")
    .single();
  if (error || !data) throw new Error(`[20] wydarzenie ${key}: ${error?.message ?? "brak"}`);
  return data as Ev;
}

test("logowanie organizatora (sesja dla testów adresu i ostrzeżeń)", async ({ page }) => {
  await organizationId();
  await loginWithMagicLink(page, "/login", state().organizerEmail);
  await expect(page).toHaveURL(/\/admin/);
  await page.context().storageState({ path: ORGANIZER_STATE });
});

test.describe("panel organizatora", () => {
  test.use({ storageState: ORGANIZER_STATE });

  test("zmiana adresu: stary link przekierowuje na nowy, inne wydarzenie nie zajmie starego", async ({ page, browser }) => {
    const ev = await createEvent("adres");
    const oldSlug = ev.slug;
    const newSlug = `e2e-20-nowy-${RUN}`;

    await page.goto(`/admin/events/${ev.id}/settings`);
    await expect(page.getByText(/będą przekierowywać/)).toHaveCount(0);
    const field = page.locator("#slug");
    await field.fill(newSlug);
    await expect(page.getByText(/będą przekierowywać na nowy adres/)).toBeVisible();
    page.once("dialog", (d) => d.accept());
    await page.getByRole("button", { name: "Zapisz zmiany" }).click();
    await expect(page.getByText("Zapisano zmiany.")).toBeVisible();
    await expect
      .poll(async () => (await admin().from("events").select("slug").eq("id", ev.id).single()).data?.slug)
      .toBe(newSlug);

    // Stary adres z podstroną i parametrami → nowy adres, ta sama podstrona i parametry.
    const ctx = await browser.newContext(NO_SESSION);
    const guest = await ctx.newPage();
    await guest.goto(`/e/${oldSlug}/register?ref=mail`);
    await expect(guest).toHaveURL(new RegExp(`(?:/e)?/${newSlug}/register\\?ref=mail$`));
    await guest.goto(`/e/${oldSlug}`);
    await expect(guest).toHaveURL(new RegExp(`(?:/e)?/${newSlug}$`));
    await expect(guest.getByRole("heading", { level: 1, name: ev.name })).toBeVisible();
    await ctx.close();

    // Inne wydarzenie nie może wziąć dawnego adresu.
    const other = await createEvent("inne");
    await page.goto(`/admin/events/${other.id}/settings`);
    await page.locator("#slug").fill(oldSlug);
    await expect(page.getByText("Ten adres jest zajęty")).toBeVisible();

    // Powrót do starego adresu: działa wprost, a nowy (już dawny) przekierowuje na niego.
    await page.goto(`/admin/events/${ev.id}/settings`);
    await page.locator("#slug").fill(oldSlug);
    await expect(page.getByText("Ten adres jest zajęty")).toHaveCount(0);
    page.once("dialog", (d) => d.accept());
    await page.getByRole("button", { name: "Zapisz zmiany" }).click();
    await expect
      .poll(async () => (await admin().from("events").select("slug").eq("id", ev.id).single()).data?.slug)
      .toBe(oldSlug);
    const ctx2 = await browser.newContext(NO_SESSION);
    const guest2 = await ctx2.newPage();
    await guest2.goto(`/e/${oldSlug}`);
    await expect(guest2).toHaveURL(new RegExp(`(?:/e)?/${oldSlug}$`));
    await guest2.goto(`/e/${newSlug}`);
    await expect(guest2).toHaveURL(new RegExp(`(?:/e)?/${oldSlug}$`));
    await ctx2.close();
  });

  test("jasny kolor akcentu: ostrzeżenie i ciemniejsza propozycja", async ({ page }) => {
    const ev = await createEvent("kontrast");
    await page.goto(`/admin/events/${ev.id}/settings?tab=branding`);
    const color = page.locator("#primary_color");
    await expect(page.getByText(/słabo widoczny jako tekst/)).toHaveCount(0);
    await color.fill("#ffeb3b");
    await expect(page.getByText(/słabo widoczny jako tekst/)).toBeVisible();
    await page.getByRole("button", { name: /Użyj ciemniejszego odcienia/ }).click();
    await expect(page.getByText(/słabo widoczny jako tekst/)).toHaveCount(0);
    const suggested = await color.inputValue();
    expect(suggested).not.toBe("#ffeb3b");
    await page.getByRole("button", { name: "Zapisz kolor" }).click();
    await expect
      .poll(async () => (await admin().from("events").select("primary_color").eq("id", ev.id).single()).data?.primary_color)
      .toBe(suggested);
  });

  test("publikacja bez wyglądu: ostrzeżenie z listą braków startu zapisów (bez agendy), można opublikować mimo to", async ({ page }) => {
    const ev = await createEvent("publikacja", { status: "draft" });
    await page.goto(`/admin/events/${ev.id}/settings`);
    await page.getByRole("button", { name: "Opublikuj event" }).click();
    const dialog = page.getByRole("alertdialog");
    await expect(dialog.getByText("Strona nie jest jeszcze gotowa. Brakuje:")).toBeVisible();
    // Agenda należy do kolejnego etapu — nie blokuje otwarcia zapisów.
    await expect(dialog.getByRole("link", { name: "Program" })).toHaveCount(0);
    await expect(dialog.getByRole("link", { name: "Wygląd strony" })).toBeVisible();
    await dialog.getByRole("button", { name: "Opublikuj mimo to" }).click();
    await expect
      .poll(async () => (await admin().from("events").select("status").eq("id", ev.id).single()).data?.status)
      .toBe("published");
  });

  test("gotowe wydarzenie publikuje się bez ostrzeżenia", async ({ page }) => {
    const ev = await createEvent("gotowe", { status: "draft", logo_url: "https://example.com/logo.png" });
    await admin().from("sessions").insert({ event_id: ev.id, title: "Otwarcie", starts_at: at(14, 9), ends_at: at(14, 10) });
    await page.goto(`/admin/events/${ev.id}/settings`);
    await page.getByRole("button", { name: "Opublikuj event" }).click();
    const dialog = page.getByRole("alertdialog");
    await expect(dialog.getByText(/Brakuje:/)).toHaveCount(0);
    await expect(dialog.getByRole("button", { name: "Opublikuj", exact: true })).toBeVisible();
  });
});
