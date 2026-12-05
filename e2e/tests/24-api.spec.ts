import { expect, test } from "@playwright/test";
import { admin, loginWithMagicLink, state, waitForAppMail } from "../helpers";

// API organizatora: klucze tworzone w panelu (pełny klucz pokazany raz), odczyt tylko własnych
// wydarzeń, dodanie uczestnika kluczem z zapisem (bez duplikatu, z biletem mailem), unieważnienie.

test.describe.configure({ mode: "serial" });

const ORGANIZER_STATE = "e2e/.organizer-24.json";
const RUN = Date.now().toString(36);
let readKey = "";
let writeKey = "";

test("logowanie organizatora (sesja dla testów API)", async ({ page }) => {
  await loginWithMagicLink(page, "/login", state().organizerEmail);
  await expect(page).toHaveURL(/\/admin/);
  await page.context().storageState({ path: ORGANIZER_STATE });
});

test.describe("panel i API", () => {
  test.use({ storageState: ORGANIZER_STATE });

  test("klucze: tworzenie (odczyt, zapis) — pełny klucz widoczny tylko raz", async ({ page }) => {
    await page.goto("/admin");
    await page.getByRole("link", { name: "API", exact: true }).click();
    await expect(page.getByRole("heading", { level: 1, name: "API" })).toBeVisible();

    await page.getByLabel("Nazwa klucza").fill(`Raporty ${RUN}`);
    await page.getByRole("button", { name: "Utwórz klucz" }).click();
    const shown = page.locator("code", { hasText: /^evk_/ });
    await expect(shown).toBeVisible();
    readKey = (await shown.textContent())!.trim();

    // „Wypróbuj”: nowy klucz jest już w polu; prawdziwe zapytanie z przeglądarki.
    await expect(page.getByLabel("Klucz API")).toHaveValue(readKey);
    await page.getByLabel("Zapytanie").selectOption({ label: "GET Lista wydarzeń" });
    await page.getByRole("button", { name: "Wyślij zapytanie" }).click();
    await expect(page.getByText("Odpowiedź:")).toBeVisible();
    // Pierwsza strona listy (inne testy dodają wydarzenia, więc konkretne nazwy mogą być dalej).
    await expect(page.getByLabel("Treść odpowiedzi")).toContainText('"data": [');
    await expect(page.getByLabel("Treść odpowiedzi")).toContainText('"total":');
    await expect(page.locator("text=Odpowiedź:").locator("..").getByText("200", { exact: true })).toBeVisible();
    // Polecenia do terminala nie pokazują pełnego klucza.
    await expect(page.getByText(readKey.slice(0, 12) + "…").first()).toBeAttached();
    await page.getByLabel("Klucz API").fill("evk_" + "x".repeat(43));
    await page.getByRole("button", { name: "Wyślij zapytanie" }).click();
    await expect(page.locator("text=Odpowiedź:").locator("..").getByText("401", { exact: true })).toBeVisible();

    await page.reload();
    await expect(page.locator("code", { hasText: /^evk_/ })).toHaveCount(0);
    await expect(page.getByText(`Raporty ${RUN}`)).toBeVisible();
    await expect(page.getByText(`${readKey.slice(0, 12)}…`)).toBeVisible();

    await page.getByLabel("Nazwa klucza").fill(`CRM ${RUN}`);
    await page.getByRole("checkbox", { name: /Zapis: dodawanie uczestników/ }).click();
    await page.getByRole("button", { name: "Utwórz klucz" }).click();
    const shown2 = page.locator("code", { hasText: /^evk_/ });
    await expect(shown2).toBeVisible();
    writeKey = (await shown2.textContent())!.trim();
    expect(writeKey).not.toBe(readKey);

    // W bazie tylko skrót — pełnego klucza nie ma nigdzie.
    const { data } = await admin().from("organization_api_keys").select("key_hash, key_prefix").eq("name", `CRM ${RUN}`).single();
    expect(data!.key_hash).toMatch(/^[0-9a-f]{64}$/);
    expect(JSON.stringify(data)).not.toContain(writeKey);
  });

  test("odczyt: tylko własne wydarzenia; obce → 404; bez klucza → 401", async ({ request }) => {
    const auth = { Authorization: `Bearer ${readKey}` };
    expect((await request.get("/api/v1/events")).status()).toBe(401);

    const list = await request.get("/api/v1/events?limit=200", { headers: auth });
    expect(list.status()).toBe(200);
    // Jawne UTF-8 — inaczej np. Windows PowerShell psuje polskie znaki w nazwach.
    expect(list.headers()["content-type"]).toBe("application/json; charset=utf-8");
    const body = await list.json();
    const ids = body.data.map((e: { id: string }) => e.id);
    expect(ids).toContain(state().events.open.id);
    expect(body.pagination).toMatchObject({ limit: 200, offset: 0 });

    const one = await request.get(`/api/v1/events/${state().events.open.id}`, { headers: auth });
    expect(one.status()).toBe(200);
    expect((await one.json()).data).toMatchObject({ id: state().events.open.id, counts: expect.any(Object) });

    // Polska nazwa wraca bez zmian (bajty UTF-8 odczytane jako UTF-8).
    const openEvent = state().events.open;
    await admin().from("events").update({ name: `Łódź Zażółć ${RUN}` }).eq("id", openEvent.id);
    try {
      const named = await request.get(`/api/v1/events/${openEvent.id}`, { headers: auth });
      expect(new TextDecoder("utf-8").decode(await named.body())).toContain(`Łódź Zażółć ${RUN}`);
    } finally {
      await admin().from("events").update({ name: openEvent.name }).eq("id", openEvent.id);
    }

    const sessions = await request.get(`/api/v1/events/${state().events.open.id}/sessions`, { headers: auth });
    expect(sessions.status()).toBe(200);
    expect(Array.isArray((await sessions.json()).data)).toBe(true);

    // Wydarzenie innej organizacji — 404, jak nieistniejące.
    const db = admin();
    const { data: user } = await db.auth.admin.createUser({ email: `inna-${RUN}@e2e.test`, email_confirm: true });
    const { data: org } = await db.from("organizations").insert({ name: "Inna", slug: `inna-${RUN}`, owner_user_id: user.user!.id }).select("id").single();
    const { data: foreign } = await db
      .from("events")
      .insert({ organization_id: org!.id, name: "Obce", slug: `obce-${RUN}`, starts_at: new Date().toISOString(), ends_at: new Date(Date.now() + 36e5).toISOString() })
      .select("id")
      .single();
    expect((await request.get(`/api/v1/events/${foreign!.id}`, { headers: auth })).status()).toBe(404);
    expect((await request.get(`/api/v1/events/${foreign!.id}/attendees`, { headers: auth })).status()).toBe(404);
  });

  test("zapis: klucz tylko do odczytu → 403; z zapisem → 201 z biletem, ponownie → 200 bez duplikatu", async ({ request }) => {
    const eventId = state().events.open.id;
    const email = `api-${RUN}@example.com`;
    const payload = { email, first_name: "Ola", last_name: "Api", company: "Integracja" };

    const denied = await request.post(`/api/v1/events/${eventId}/attendees`, { headers: { Authorization: `Bearer ${readKey}` }, data: payload });
    expect(denied.status()).toBe(403);

    const created = await request.post(`/api/v1/events/${eventId}/attendees`, { headers: { Authorization: `Bearer ${writeKey}` }, data: payload });
    expect(created.status()).toBe(201);
    const body = await created.json();
    expect(body).toMatchObject({ created: true, ticket_sent: true, data: { email, status: "approved", source: "import" } });
    await waitForAppMail(email, /./);

    const again = await request.post(`/api/v1/events/${eventId}/attendees`, { headers: { Authorization: `Bearer ${writeKey}` }, data: payload });
    expect(again.status()).toBe(200);
    expect((await again.json()).created).toBe(false);
    const { count } = await admin().from("attendees").select("id", { count: "exact", head: true }).eq("event_id", eventId).eq("email", email);
    expect(count).toBe(1);

    const filtered = await request.get(`/api/v1/events/${eventId}/attendees?email=${encodeURIComponent(email)}`, {
      headers: { Authorization: `Bearer ${readKey}` },
    });
    expect((await filtered.json()).data).toHaveLength(1);

    const bad = await request.post(`/api/v1/events/${eventId}/attendees`, { headers: { Authorization: `Bearer ${writeKey}` }, data: { email: "zly" } });
    expect(bad.status()).toBe(400);
  });

  test("unieważnienie w panelu → klucz przestaje działać", async ({ page, request }) => {
    await page.goto("/admin/api");
    const row = page.getByRole("listitem").filter({ hasText: `Raporty ${RUN}` });
    page.once("dialog", (d) => d.accept());
    await row.getByRole("button", { name: "Unieważnij" }).click();
    await expect(row.getByText("unieważniony")).toBeVisible();
    expect((await request.get("/api/v1/events", { headers: { Authorization: `Bearer ${readKey}` } })).status()).toBe(401);
  });
});

test("dzienny limit w bazie: consume_usage przepuszcza do limitu i blokuje ponad nim", async () => {
  const db = admin();
  const { data: org } = await db.from("organizations").select("id").eq("slug", "e2e-org").single();
  const kind = `e2e_${RUN}`;
  const calls = [];
  for (let i = 0; i < 3; i++) {
    const { data, error } = await db.rpc("consume_usage", { p_org: org!.id, p_kind: kind, p_limit: 2 });
    expect(error).toBeNull();
    calls.push(data);
  }
  expect(calls).toEqual([true, true, false]);
  const { data: row } = await db.from("usage_counters").select("count").eq("organization_id", org!.id).eq("kind", kind).single();
  expect(row!.count).toBe(2);
});
