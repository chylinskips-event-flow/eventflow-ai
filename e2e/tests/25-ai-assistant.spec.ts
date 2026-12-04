import { expect, test } from "@playwright/test";
import { admin, loginWithMagicLink, state } from "../helpers";
import { FAKE_RESEND_URL } from "../env";

// Asystent AI organizatora: czat w panelu wydarzenia (atrapa API modelu na serwerze testowym).
// Model dostaje dane wydarzenia w prompcie; odpowiedź przychodzi strumieniowo; odmowa modelu
// kończy się komunikatem; obcy organizator nie ma dostępu do czatu cudzego wydarzenia.

test.describe.configure({ mode: "serial" });

const ORGANIZER_STATE = "e2e/.organizer-25.json";

type FakeRequest = {
  headers: { "anthropic-beta": string | null };
  body: {
    model: string;
    stream: boolean;
    fallbacks: unknown;
    system: { text: string }[];
    messages: { role: string; content: string }[];
  };
};

async function assistantRequests(): Promise<FakeRequest[]> {
  const res = await fetch(`${FAKE_RESEND_URL}/__anthropic`);
  return ((await res.json()) as FakeRequest[]).filter((r) => r.body.stream);
}

test("logowanie organizatora", async ({ page }) => {
  await loginWithMagicLink(page, "/login", state().organizerEmail);
  await expect(page).toHaveURL(/\/admin/);
  await page.context().storageState({ path: ORGANIZER_STATE });
});

test.describe("czat", () => {
  test.use({ storageState: ORGANIZER_STATE });

  test("pytanie z podpowiedzi i własne: odpowiedź strumieniowo, dane wydarzenia w prompcie, historia", async ({ page }) => {
    const event = state().events.open;
    const before = (await assistantRequests()).length;

    await page.goto(`/admin/events/${event.id}`);
    await page.getByRole("link", { name: "Asystent AI" }).first().click();
    await expect(page.getByRole("heading", { level: 1, name: "Asystent AI" })).toBeVisible();
    await expect(page.getByText(/niczego sam nie\s+zmienia/)).toBeVisible();

    await page.getByRole("button", { name: "Napisz krótki opis wydarzenia na stronę" }).click();
    await expect(page.getByText("Odpowiedź testowa: Napisz krótki opis wydarzenia na stronę")).toBeVisible();
    await expect(page.getByRole("button", { name: "Kopiuj" })).toBeVisible();

    const box = page.getByLabel("Wiadomość do asystenta");
    await box.fill("Ile osób jest zapisanych?");
    await box.press("Enter");
    await expect(page.getByText("Odpowiedź testowa: Ile osób jest zapisanych?")).toBeVisible();

    const sent = (await assistantRequests()).slice(before);
    expect(sent).toHaveLength(2);
    const last = sent[1];
    expect(last.headers["anthropic-beta"]).toContain("server-side-fallback-2026-07-01");
    expect(last.body.fallbacks).toBe("default");
    expect(last.body.system.map((s) => s.text).join("\n")).toContain(`- Nazwa: ${event.name}`);
    expect(last.body.messages.map((m) => m.role)).toEqual(["user", "assistant", "user"]);
    expect(last.body.messages[1].content).toBe("Odpowiedź testowa: Napisz krótki opis wydarzenia na stronę");

    // Rozmowa zostaje po odświeżeniu (sessionStorage); „Nowa rozmowa” czyści.
    await page.reload();
    await expect(page.getByText("Odpowiedź testowa: Ile osób jest zapisanych?")).toBeVisible();
    await page.getByRole("button", { name: "Nowa rozmowa" }).click();
    await expect(page.getByText("Od czego zacząć?")).toBeVisible();
  });

  test("odmowa modelu: częściowa odpowiedź znika, jest komunikat", async ({ page }) => {
    await page.goto(`/admin/events/${state().events.open.id}/asystent`);
    const box = page.getByLabel("Wiadomość do asystenta");
    await box.fill("ODMOWA proszę");
    await page.getByRole("button", { name: "Wyślij" }).click();
    await expect(page.getByRole("alert").filter({ hasText: "Asystent nie może odpowiedzieć na tę wiadomość" })).toBeVisible();
    await expect(page.getByText("Częściowa")).toHaveCount(0);
  });

  test("API odrzuca betę fallbacków (400): asystent ponawia bez niej i odpowiada", async ({ page }) => {
    const before = (await assistantRequests()).length;
    await page.goto(`/admin/events/${state().events.open.id}/asystent`);
    await page.getByLabel("Wiadomość do asystenta").fill("BEZBETY napisz post");
    await page.getByRole("button", { name: "Wyślij" }).click();
    await expect(page.getByText("Odpowiedź testowa: BEZBETY napisz post")).toBeVisible();
    const sent = (await assistantRequests()).slice(before);
    expect(sent.map((r) => !!r.headers["anthropic-beta"]?.includes("server-side-fallback"))).toEqual([true, false]);
    expect(sent[1].body.fallbacks).toBeUndefined();
  });

  test("walidacja i dostęp: pusta rozmowa → 400, cudze wydarzenie → 404", async ({ page }) => {
    const ok = await page.request.post(`/admin/events/${state().events.open.id}/asystent/chat`, {
      data: { messages: [{ role: "assistant", content: "x" }] },
    });
    expect(ok.status()).toBe(400);
    const RUN = Date.now().toString(36);
    const db = admin();
    const { data: user } = await db.auth.admin.createUser({ email: `inna-ai-${RUN}@e2e.test`, email_confirm: true });
    const { data: org } = await db.from("organizations").insert({ name: "Inna AI", slug: `inna-ai-${RUN}`, owner_user_id: user.user!.id }).select("id").single();
    const { data: other } = await db
      .from("events")
      .insert({ organization_id: org!.id, name: "Obce AI", slug: `obce-ai-${RUN}`, starts_at: new Date().toISOString(), ends_at: new Date(Date.now() + 36e5).toISOString() })
      .select("id")
      .single();
    const foreign = await page.request.post(`/admin/events/${other!.id}/asystent/chat`, {
      data: { messages: [{ role: "user", content: "x" }] },
    });
    expect(foreign.status()).toBe(404);
  });
});
