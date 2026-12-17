import { expect, test } from "@playwright/test";
import { admin, loginWithMagicLink, state, waitForAppMail } from "../helpers";

// Organizator: logowanie magic linkiem, zatwierdzanie uczestnika, recepcja, link obsługi.

async function addAttendee(eventId: string, first: string, status: "approved" | "pending") {
  const { data, error } = await admin()
    .from("attendees")
    .insert({ event_id: eventId, first_name: first, last_name: "Testowy", email: `${first.toLowerCase()}@e2e.test`, status })
    .select("id, qr_code_token, check_in_token")
    .single();
  if (error) throw new Error(error.message);
  return data;
}

test.describe.configure({ mode: "serial" });

// Obsługa recepcji i partner otwierają linki w czystej przeglądarce, bez sesji organizatora.
const NO_SESSION = { storageState: { cookies: [], origins: [] } };

test("logowanie organizatora i lista wydarzeń", async ({ page }) => {
  const { organizerEmail, events } = state();
  await loginWithMagicLink(page, "/login", organizerEmail);
  await expect(page).toHaveURL(/\/admin/);
  await expect(page.getByText(events.open.name).first()).toBeVisible();
  await page.context().storageState({ path: "e2e/.organizer.json" });
});

test.describe("zalogowany organizator", () => {
  test.use({ storageState: "e2e/.organizer.json" });

  test("zatwierdzenie uczestnika wysyła mail z QR", async ({ page }) => {
    const { events } = state();
    await addAttendee(events.approval.id, "Zenon", "pending");
    await page.goto(`/admin/events/${events.approval.id}/attendees?tab=pending`);
    await page.getByRole("button", { name: "Zatwierdź" }).first().click();
    await waitForAppMail("zenon@e2e.test", /Potwierdzenie rejestracji/);
    const { data } = await admin().from("attendees").select("status").eq("email", "zenon@e2e.test").single();
    expect(data?.status).toBe("approved");
  });

  test("recepcja: zameldowanie z listy i cofnięcie", async ({ page }) => {
    const { events } = state();
    await addAttendee(events.open.id, "Marek", "approved");
    await page.goto(`/admin/events/${events.open.id}/reception`);
    const row = page.locator("div.rounded-lg.border", { hasText: "Marek Testowy" });
    await row.getByRole("button", { name: "Zamelduj" }).click();
    await expect(row.getByRole("button", { name: "Cofnij zameldowanie" })).toBeVisible();
    const after = await admin().from("attendees").select("checked_in_at").eq("email", "marek@e2e.test").single();
    expect(after.data?.checked_in_at).not.toBeNull();
    await row.getByRole("button", { name: "Cofnij zameldowanie" }).click();
    await expect(row.getByRole("button", { name: "Zamelduj" })).toBeVisible();
  });

  test("link obsługi recepcji działa bez logowania", async ({ page, browser }) => {
    const { events } = state();
    await addAttendee(events.open.id, "Kasia", "approved");
    const token = crypto.randomUUID();
    await admin().from("events").update({ reception_token: token }).eq("id", events.open.id);
    const staff = await browser.newContext(NO_SESSION);
    const s = await staff.newPage();
    await s.goto(`/e/${events.open.slug}/recepcja/${token}`);
    const row = s.locator("div.rounded-lg.border", { hasText: "Kasia Testowy" });
    await row.getByRole("button", { name: "Zamelduj" }).click();
    await expect(row.getByRole("button", { name: "Cofnij zameldowanie" })).toBeVisible();
    await admin().from("events").update({ reception_token: null }).eq("id", events.open.id);
    await s.reload();
    await expect(s.getByText("Link nieaktywny")).toBeVisible();
    await staff.close();
    void page;
  });

  test("recepcja: stanowiska widzą zameldowania z innych stanowisk bez przeładowania", async ({ page, browser }) => {
    const { events } = state();
    const ola = await addAttendee(events.open.id, "Ola", "approved");
    const token = crypto.randomUUID();
    await admin().from("events").update({ reception_token: token }).eq("id", events.open.id);
    const staff = await browser.newContext(NO_SESSION);
    const s = await staff.newPage();
    await s.goto(`/e/${events.open.slug}/recepcja/${token}`);
    await page.goto(`/admin/events/${events.open.id}/reception`);
    const staffRow = s.locator("div.rounded-lg.border", { hasText: "Ola Testowy" });
    const orgRow = page.locator("div.rounded-lg.border", { hasText: "Ola Testowy" });
    await expect(staffRow.getByRole("button", { name: "Zamelduj" })).toBeVisible();
    await expect(orgRow.getByRole("button", { name: "Zamelduj" })).toBeVisible();

    // Zameldowanie na innym stanowisku (zapis w bazie), potem cykl synchronizacji (powrót do karty).
    await admin().from("attendees").update({ checked_in_at: new Date().toISOString() }).eq("id", ola.id);
    for (const p of [s, page]) await p.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
    await expect(staffRow.getByRole("button", { name: "Cofnij zameldowanie" })).toBeVisible();
    await expect(orgRow.getByRole("button", { name: "Cofnij zameldowanie" })).toBeVisible();

    // Trasa w ścieżce wydarzenia: tylko token; żądanie organizatora odrzucone.
    const ok = await s.request.post(`/e/${events.open.slug}/staff-presence`, { data: { scope: "reception", token } });
    expect(ok.status()).toBe(200);
    const body = (await ok.json()) as { ok: boolean; present: Array<[string, string]> };
    expect(body.ok).toBe(true);
    expect(body.present.map(([id]) => id)).toContain(ola.id);
    const org = await s.request.post(`/e/${events.open.slug}/staff-presence`, {
      data: { scope: "reception", eventId: events.open.id },
    });
    expect(org.status()).toBe(400);
    // Bez sesji organizatora panel organizatora nie dostanie danych.
    const anon = await s.request.post("/api/staff-presence", { data: { scope: "reception", eventId: events.open.id } });
    expect(anon.status()).toBe(403);

    await admin().from("events").update({ reception_token: null }).eq("id", events.open.id);
    const off = await s.request.post("/api/staff-presence", { data: { scope: "reception", token } });
    expect(await off.json()).toEqual({ ok: false, error: "link_inactive" });
    await admin().from("attendees").update({ checked_in_at: null }).eq("id", ola.id);
    await staff.close();
  });

  test("zaproszenie partnera: mail z linkiem i panel partnera", async ({ page, browser }) => {
    const { events, partnerId, partnerEmail } = state();
    await page.goto(`/admin/events/${events.open.id}/partners/${partnerId}?tab=dostep`);
    await page.locator("#invite-email").fill(partnerEmail);
    await page.getByRole("button", { name: "Zaproś" }).click();
    const mail = await waitForAppMail(partnerEmail, /.*/);
    const invite = [...mail.html.matchAll(/href="([^"]+partner\/invite\/[^"]+)"/g)].map((m) => m[1])[0];
    expect(invite, "link zaproszenia w mailu").toBeTruthy();

    const partnerCtx = await browser.newContext(NO_SESSION);
    const p = await partnerCtx.newPage();
    await p.goto(invite.replace(/&amp;/g, "&"));
    const { latestAuthLink } = await import("../helpers");
    const sent = new Date(Date.now() - 1000);
    await p.getByRole("button", { name: /zaloguj|wyślij|link/i }).first().click();
    await p.goto(await latestAuthLink(partnerEmail, sent));
    await expect(p).toHaveURL(/\/partner/);
    await expect(p.getByText("Partner E2E").first()).toBeVisible();
    await partnerCtx.close();
  });
});
