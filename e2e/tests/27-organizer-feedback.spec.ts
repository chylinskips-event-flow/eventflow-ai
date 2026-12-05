import { expect, test } from "@playwright/test";
import { admin, loginWithMagicLink, state } from "../helpers";

// Poprawki po uwagach organizatora: obowiązkowe dane uczestnika, pytania z sali per sesja,
// zdjęcie na identyfikatorze, samouczek panelu i stopka strony głównej.

test.describe.configure({ mode: "serial" });

const ORGANIZER_STATE = "e2e/.organizer-27.json";
const RUN = Date.now().toString(36);
let event = { id: "", slug: "" };
let sessionId = "";

test("przygotowanie: wydarzenie z sesją i logowanie", async ({ page }) => {
  const db = admin();
  const { data: open } = await db.from("events").select("organization_id, starts_at, ends_at").eq("id", state().events.open.id).single();
  const { data: created } = await db
    .from("events")
    .insert({
      organization_id: open!.organization_id,
      name: `E2E Uwagi ${RUN}`,
      slug: `e2e-uwagi-${RUN}`,
      status: "published",
      timezone: "Europe/Warsaw",
      starts_at: open!.starts_at,
      ends_at: open!.ends_at,
      requires_approval: false,
    })
    .select("id, slug")
    .single();
  event = created!;
  const { data: s } = await db
    .from("sessions")
    .insert({ event_id: event.id, title: "Sesja bez pytań", starts_at: open!.starts_at, ends_at: open!.ends_at })
    .select("id")
    .single();
  sessionId = s!.id;

  await loginWithMagicLink(page, "/login", state().organizerEmail);
  await expect(page).toHaveURL(/\/admin/);
  await page.context().storageState({ path: ORGANIZER_STATE });
});

test.describe("organizator", () => {
  test.use({ storageState: ORGANIZER_STATE });

  test("obowiązkowa firma i stanowisko: zapis w Ustawieniach, opis danych dla partnerów", async ({ page }) => {
    await page.goto(`/admin/events/${event.id}/settings`);
    await page.getByRole("checkbox", { name: "Firma" }).check();
    await page.getByRole("checkbox", { name: "Stanowisko" }).check();
    await expect(page.getByText("imię, nazwisko, e-mail, firma, stanowisko")).toBeVisible();
    await page.getByRole("button", { name: "Zapisz zmiany" }).first().click();
    await expect
      .poll(async () => (await admin().from("events").select("required_attendee_fields").eq("id", event.id).single()).data)
      .toEqual({ required_attendee_fields: ["company", "job_title"] });
  });

  test("zdjęcie na identyfikatorze: wybór zapisany od razu", async ({ page }) => {
    await page.goto(`/admin/events/${event.id}/settings?tab=identyfikatory`);
    await page.getByRole("radio", { name: "Bez zdjęcia i inicjałów" }).check();
    await expect(page.getByRole("status").filter({ hasText: "Zapisano." })).toBeVisible();
    await expect(page.getByText("Imię i nazwisko (bez zdjęcia i inicjałów)")).toBeVisible();
    const { data } = await admin().from("events").select("badge_avatar").eq("id", event.id).single();
    expect(data!.badge_avatar).toBe("brak");
  });

  test("sesja: wyłączenie pytań z sali", async ({ page }) => {
    await page.goto(`/admin/events/${event.id}/sessions`);
    await page.getByRole("button", { name: "Edytuj sesję: Sesja bez pytań" }).click();
    await page.getByRole("checkbox", { name: /Pytania z sali do tej sesji/ }).uncheck();
    await page.getByRole("button", { name: "Zapisz zmiany" }).click();
    await expect
      .poll(async () => (await admin().from("sessions").select("questions_enabled").eq("id", sessionId).single()).data)
      .toEqual({ questions_enabled: false });
  });

  test("samouczek: sam przy pierwszym wejściu, Dalej/Wstecz/Pomiń, potem tylko z przycisku", async ({ page }) => {
    // Testy automatyczne nie dostają samouczka same z siebie — tu udajemy zwykłą przeglądarkę.
    await page.addInitScript(() => Object.defineProperty(navigator, "webdriver", { get: () => false }));
    await page.goto(`/admin/events/${event.id}`);
    const tour = page.getByRole("dialog", { name: "Witaj w panelu wydarzenia" });
    await expect(tour).toBeVisible();
    await tour.getByRole("button", { name: "Dalej" }).click();
    await page.getByRole("dialog").getByRole("button", { name: "Dalej" }).click();
    await expect(page.getByRole("dialog", { name: "Pulpit" })).toBeVisible();
    await expect(page.getByRole("dialog")).toContainText("Krok 3 z");
    await page.getByRole("dialog").getByRole("button", { name: "Wstecz" }).click();
    await expect(page.getByRole("dialog", { name: "Twoje wydarzenie" })).toBeVisible();
    await page.getByRole("dialog").getByRole("button", { name: "Pomiń" }).click();
    await expect(page.getByRole("dialog")).toHaveCount(0);

    await page.reload();
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await expect(page.getByRole("dialog")).toHaveCount(0);

    await page.getByRole("button", { name: "Samouczek" }).click();
    await expect(page.getByRole("dialog", { name: "Witaj w panelu wydarzenia" })).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog")).toHaveCount(0);
  });

  test("przewodnik strony Bilety: przycisk „Jak to działa?”, kroki przy zakładkach", async ({ page }) => {
    await page.goto(`/admin/events/${event.id}/tickets`);
    await page.getByRole("button", { name: "Jak to działa?" }).click();
    await expect(page.getByRole("dialog", { name: "Typy biletów" })).toBeVisible();
    await page.getByRole("dialog").getByRole("button", { name: "Dalej" }).click();
    await expect(page.getByRole("dialog", { name: "Dodaj typ biletu" })).toBeVisible();
    await page.getByRole("dialog").getByRole("button", { name: "Dalej" }).click();
    await page.getByRole("dialog").getByRole("button", { name: "Dalej" }).click();
    await expect(page.getByRole("dialog", { name: "Zamówienia" })).toContainText("Krok 4 z 4");
    await page.getByRole("dialog").getByRole("button", { name: "Gotowe" }).click();
    await expect(page.getByRole("dialog")).toHaveCount(0);
  });

  test("przewodnik Recepcji startuje sam po przewodniku po panelu (raz)", async ({ page }) => {
    await page.addInitScript(() => {
      Object.defineProperty(navigator, "webdriver", { get: () => false });
      window.localStorage.setItem("eventro:tour-done", "1");
    });
    await page.goto(`/admin/events/${event.id}/reception`);
    await expect(page.getByRole("dialog", { name: "Skanuj QR" })).toBeVisible();
    await page.keyboard.press("Escape");
    await page.reload();
    await expect(page.getByRole("heading", { level: 1, name: "Recepcja" })).toBeVisible();
    await page.waitForTimeout(800);
    await expect(page.getByRole("dialog", { name: "Skanuj QR" })).toHaveCount(0);
  });

  test("nowe nazwy w menu", async ({ page }) => {
    await page.goto(`/admin/events/${event.id}`);
    const menu = page.getByRole("navigation", { name: "Menu wydarzenia" }).first();
    await expect(menu.getByRole("link", { name: "Strona wydarzenia" })).toBeVisible();
    await expect(menu.getByRole("link", { name: "Treść" })).toHaveCount(0);
  });
});

test.describe("uczestnik", () => {
  test("strona rejestracji nie wysyła do przeglądarki tokenu recepcji (ani innych sekretów wydarzenia)", async ({ page }) => {
    const token = crypto.randomUUID();
    await admin().from("events").update({ reception_token: token }).eq("id", event.id);
    const res = await page.goto(`/e/${event.slug}/register`);
    const html = await res!.text();
    expect(html).not.toContain(token);
    expect(html).not.toContain("reception_token");
    expect(html).not.toContain("organization_id");
  });

  test("nagłówek x-mw-rewritten od klienta nie wyłącza przepisywania subdomeny wydarzenia", async ({ request }) => {
    // Host subdomeny wydarzenia: z nagłówkiem nadal trafiamy na stronę wydarzenia, nie na panel.
    const res = await request.get("/admin", {
      headers: { host: `${event.slug}.e2e.invalid`, "x-mw-rewritten": "1" },
      maxRedirects: 0,
    });
    expect(res.headers()["location"] ?? "").not.toContain("/login");
  });

  test("rejestracja wymaga firmy i stanowiska (także po stronie serwera)", async ({ page }) => {
    await page.goto(`/e/${event.slug}/register`);
    await expect(page.getByText("Firma *")).toBeVisible();
    await expect(page.getByText("Branża (opcjonalnie)")).toBeVisible();
    await page.locator("#first_name").fill("Ola");
    await page.locator("#last_name").fill("Firmowa");
    await page.locator("#email").fill(`ola-${RUN}@e2e.test`);
    await page.locator("#gdpr_consent").click();
    // Omijamy walidację przeglądarki — serwer też musi odrzucić brak firmy.
    await page.locator("#company").evaluate((el) => el.removeAttribute("required"));
    await page.locator("#job_title").evaluate((el) => el.removeAttribute("required"));
    await page.getByRole("button", { name: "Zarejestruj się" }).click();
    await expect(page.getByText("Uzupełnij pole: Firma.")).toBeVisible();

    await page.locator("#company").fill("Firma SA");
    await page.locator("#job_title").fill("Dyrektorka");
    await page.getByRole("button", { name: "Zarejestruj się" }).click();
    await expect(page).toHaveURL(/\/welcome/);
  });

  test("bilet darmowy: kasa pyta o firmę i stanowisko, zapisuje je u uczestnika", async ({ page }) => {
    const { data: tt } = await admin()
      .from("ticket_types")
      .insert({ event_id: event.id, name: "Wejściówka", price: 0, currency: "PLN", enabled: true })
      .select("id")
      .single();
    await page.goto(`/e/${event.slug}/checkout?ticket=${tt!.id}`);
    await expect(page.getByText("Organizator prosi też o te dane:")).toBeVisible();
    await page.locator("#co-first").fill("Tomasz");
    await page.locator("#co-last").fill("Kasowy");
    await page.locator("#co-email").fill(`tomasz-${RUN}@e2e.test`);
    await page.locator("#co-gdpr").click();
    await page.locator("#co-company").fill("Kasa SA");
    // Serwer też pilnuje: bez stanowiska (omijamy walidację przeglądarki) → komunikat, pola zostają.
    await page.locator("#co-job_title").evaluate((el) => el.removeAttribute("required"));
    await page.getByRole("button", { name: /Zarejestruj/ }).click();
    await expect(page.getByText("Uzupełnij pole: Stanowisko.")).toBeVisible();
    await expect(page.locator("#co-company")).toHaveValue("Kasa SA");
    await expect(page.locator("#co-gdpr")).toHaveAttribute("data-state", "checked");

    await page.locator("#co-job_title").fill("Księgowy");
    await page.getByRole("button", { name: /Zarejestruj/ }).click();
    await expect(page).toHaveURL(/checkout\/success/);
    const { data } = await admin().from("attendees").select("company, job_title").eq("email", `tomasz-${RUN}@e2e.test`).single();
    expect(data).toEqual({ company: "Kasa SA", job_title: "Księgowy" });
  });

  test("pytania wyłączone w sesji: brak formularza pytań", async ({ page }) => {
    const { data: a } = await admin()
      .from("attendees")
      .insert({ event_id: event.id, first_name: "Iza", last_name: "Bezpytań", email: `iza-${RUN}@e2e.test`, status: "approved", company: "X", job_title: "Y" })
      .select("qr_code_token")
      .single();
    await page.goto(`/e/${event.slug}/a/${a!.qr_code_token}`);
    await expect(page.getByText(/Cześć, Iza/)).toBeVisible();
    await page.goto(`/e/${event.slug}/agenda/${sessionId}`);
    await expect(page.getByRole("heading", { name: "Sesja bez pytań" })).toBeVisible();
    await expect(page.getByLabel("Treść pytania")).toHaveCount(0);
    await expect(page.getByText("Pytania do prelegenta")).toHaveCount(0);
  });

  test("panel uczestnika przypomina o brakujących obowiązkowych danych", async ({ page }) => {
    const { data: a } = await admin()
      .from("attendees")
      .insert({ event_id: event.id, first_name: "Kuba", last_name: "Bilet", email: `kuba-${RUN}@e2e.test`, status: "approved" })
      .select("qr_code_token")
      .single();
    await page.goto(`/e/${event.slug}/a/${a!.qr_code_token}`);
    await expect(page.getByRole("link", { name: /Uzupełnij profil/ })).toContainText("firma, stanowisko");
  });

  test("stopka strony głównej z linkami", async ({ page }) => {
    await page.goto("/");
    const footer = page.getByRole("contentinfo");
    await expect(footer.getByRole("link", { name: "Cennik" })).toBeVisible();
    await expect(footer.getByRole("link", { name: "Kontakt" })).toBeVisible();
    await expect(footer.getByRole("link", { name: "Polityka prywatności" })).toBeVisible();
    await expect(footer).toContainText("Eventro. Wszelkie prawa zastrzeżone.");
  });
});
