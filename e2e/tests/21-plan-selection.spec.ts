import { expect, test } from "@playwright/test";
import { admin, loginWithMagicLink, state } from "../helpers";

// Wybór pakietu na czas testów (płatności wyłączone): pakiet działa od razu — funkcja spoza
// pakietu jest zablokowana z komunikatem — a powrót przywraca pełny dostęp pilotażu.
//
// Plik jest niezależny od innych: własne logowanie; na końcu usuwa wybór pakietu organizacji E2E.

test.describe.configure({ mode: "serial" });

const ORGANIZER_STATE = "e2e/.organizer-21.json";
let orgId = "";

async function organizationId(): Promise<string> {
  if (orgId) return orgId;
  const { data, error } = await admin().from("organizations").select("id").eq("slug", "e2e-org").single();
  if (error || !data) throw new Error(`[21] organizacja E2E: ${error?.message ?? "brak"}`);
  orgId = data.id;
  return orgId;
}

async function selectedPlan(): Promise<string | null> {
  const { data } = await admin()
    .from("plan_selections")
    .select("plan_key")
    .eq("organization_id", await organizationId())
    .maybeSingle();
  return (data?.plan_key as string | undefined) ?? null;
}

test.afterAll(async () => {
  await admin().from("plan_selections").delete().eq("organization_id", await organizationId());
});

test("logowanie organizatora (sesja dla testów wyboru pakietu)", async ({ page }) => {
  await organizationId();
  await loginWithMagicLink(page, "/login", state().organizerEmail);
  await expect(page).toHaveURL(/\/admin/);
  await page.context().storageState({ path: ORGANIZER_STATE });
});

test.describe("panel organizatora", () => {
  test.use({ storageState: ORGANIZER_STATE });

  test("wybór pakietu Free blokuje Business Mixera, powrót przywraca pełny dostęp", async ({ page }) => {
    const eventId = state().events.open.id;
    const mixerLock = page.getByText("Business Mixer — dostępne w pakiecie Business i wyższych.");

    await page.goto("/admin/billing");
    await expect(page.getByRole("heading", { level: 1, name: "Pakiety" })).toBeVisible();
    await expect(page.getByText("Pełny dostęp", { exact: true })).toBeVisible();
    await expect(page.getByRole("table", { name: "Porównanie funkcji pakietów" })).toBeVisible();

    await page.getByRole("button", { name: "Wybierz Free" }).click();
    await expect(page).toHaveURL(/selected=free/);
    await expect(page.getByText("Pakiet Free jest aktywny — funkcje i limity działają od teraz.")).toBeVisible();
    await expect(page.getByRole("button", { name: "Wybierz Free" })).toHaveCount(0);
    await expect.poll(selectedPlan).toBe("free");

    await page.goto(`/admin/events/${eventId}/mixer`);
    await expect(mixerLock).toBeVisible();

    await page.goto("/admin/billing");
    await page.getByRole("button", { name: "Wróć do pełnego dostępu" }).click();
    await expect(page.getByText("Przywrócono pełny dostęp pilotażu")).toBeVisible();
    await expect.poll(selectedPlan).toBeNull();

    await page.goto(`/admin/events/${eventId}/mixer`);
    await expect(page.getByRole("heading", { name: "Business Mixer" }).first()).toBeVisible();
    await expect(mixerLock).toHaveCount(0);
  });
});
