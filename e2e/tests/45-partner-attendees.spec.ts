import { expect, test, type Browser, type Page } from "@playwright/test";
import { admin, loginWithMagicLink, state, waitForAppMail } from "../helpers";

// Bilety partnera od początku do końca: organizator ustawia limit osób partnera, partner dodaje
// osobę w swoim panelu, osoba dostaje mail „Bilet partnera” z kodem QR (atrapa Resend) z informacją
// o partnerze i organizatorze, limit blokuje nadmiar (równoległe wywołania add_partner_attendee:
// dokładnie jedno wygrywa ostatnie miejsce), przy pełnym limicie adres zapisany inną drogą daje ten sam
// wynik co nowy (bez wyroczni), adres zapisany inną drogą daje neutralny komunikat, recepcja melduje
// osobę, partner usuwa niezameldowaną (wiersz zostaje jako odrzucony, dane nie znikają kaskadą;
// zameldowanej nie da się usunąć), limit planu w add_partner_attendee, organizator widzi „Od partnera”.
// Wydarzenie z wymaganą akceptacją: osoba partnera i tak jest od razu zatwierdzona (decyzja właściciela).
// Plik jest niezależny od innych: własne wydarzenie, partner i logowanie.

test.describe.configure({ mode: "serial" });

const NO_SESSION = { storageState: { cookies: [], origins: [] } };
const ORGANIZER_STATE = "e2e/.organizer-45.json";
const PARTNER_STATE = "e2e/.partner-45.json";

const RUN = Date.now().toString(36);
const PARTNER_NAME = `Partner Bilety ${RUN}`;
const PARTNER_EMAIL = `partner.45.${RUN}@e2e.test`;
const ANNA = { first: "Anna", last: `Partnerska${RUN}`, email: `anna.45.${RUN}@e2e.test` };
const BARTEK = { first: "Bartek", last: `Partnerski${RUN}`, email: `bartek.45.${RUN}@e2e.test` };
// Trzy równoległe dodania na ostatnie wolne miejsce — wygrywa dokładnie jedno (zapamiętane w data.parallel).
const CONTENDERS = [1, 2, 3].map((i) => ({ first: "Cezary", last: `Rownolegly${i}x${RUN}`, email: `cezary${i}.45.${RUN}@e2e.test` }));
const REGULAR = { first: "Dorota", last: `Zwykla${RUN}`, email: `dorota.45.${RUN}@e2e.test` };

const data = { eventId: "", slug: "", partnerId: "", parallelId: "", parallel: CONTENDERS[0] };

async function createData() {
  const db = admin();
  const { events } = state();
  const { data: base, error: baseErr } = await db
    .from("events")
    .select("organization_id, timezone, starts_at, ends_at, location")
    .eq("id", events.open.id)
    .single();
  if (baseErr || !base) throw new Error(`[45] wydarzenie bazowe: ${baseErr?.message}`);

  const { data: event, error: eventErr } = await db
    .from("events")
    .insert({ ...base, slug: `e2e-partner-45-${RUN}`, name: `E2E Bilety Partnera ${RUN}`, status: "published", requires_approval: true })
    .select("id, slug")
    .single();
  if (eventErr || !event) throw new Error(`[45] wydarzenie: ${eventErr?.message}`);

  const { data: partner, error: partnerErr } = await db
    .from("partners")
    .insert({ event_id: event.id, name: PARTNER_NAME, tier: "gold" })
    .select("id, attendee_quota")
    .single();
  if (partnerErr || !partner) throw new Error(`[45] partner: ${partnerErr?.message}`);
  expect(partner.attendee_quota, "domyślnie partner nie ma miejsc").toBe(0);

  const { data: user, error: userErr } = await db.auth.admin.createUser({ email: PARTNER_EMAIL, email_confirm: true });
  if (userErr || !user.user) throw new Error(`[45] konto partnera: ${userErr?.message}`);
  const { error: accErr } = await db.from("partner_access").insert({
    partner_id: partner.id,
    event_id: event.id,
    email: PARTNER_EMAIL,
    user_id: user.user.id,
    accepted_at: new Date().toISOString(),
  });
  if (accErr) throw new Error(`[45] dostęp partnera: ${accErr.message}`);

  // Zwykły uczestnik zapisany inną drogą — partner nie może się dowiedzieć, że jest na liście.
  const { error: regErr } = await db.from("attendees").insert({
    event_id: event.id,
    first_name: REGULAR.first,
    last_name: REGULAR.last,
    email: REGULAR.email,
    status: "approved",
  });
  if (regErr) throw new Error(`[45] uczestnik: ${regErr.message}`);

  data.eventId = event.id;
  data.slug = event.slug;
  data.partnerId = partner.id;
}

/** Aktywne osoby partnera (usunięte przez partnera zostają jako 'rejected' — pomijamy je). */
async function partnerAttendees() {
  const { data: rows, error } = await admin()
    .from("attendees")
    .select("id, email, status, partner_id, networking_visible, checked_in_at, ticket_sent_at, imported_at")
    .eq("event_id", data.eventId)
    .eq("partner_id", data.partnerId)
    .in("status", ["pending", "approved"]);
  if (error) throw new Error(error.message);
  return rows ?? [];
}

function addViaRpc(who: { first: string; last: string; email: string }, planLimit: number | null = null) {
  return admin().rpc("add_partner_attendee", {
    p_partner_id: data.partnerId,
    p_event_id: data.eventId,
    p_first_name: who.first,
    p_last_name: who.last,
    p_email: who.email,
    p_plan_limit: planLimit,
  });
}

const partnerAdminUrl = () => `/admin/events/${data.eventId}/partners/${data.partnerId}?tab=bilety`;
const adminPanel = (page: Page) => page.locator("#partner-admin-tabpanel-bilety");

async function organizerPage(browser: Browser) {
  const ctx = await browser.newContext({ storageState: ORGANIZER_STATE });
  return { ctx, page: await ctx.newPage() };
}

async function partnerPage(browser: Browser) {
  const ctx = await browser.newContext({ storageState: PARTNER_STATE });
  return { ctx, page: await ctx.newPage() };
}

async function addPerson(p: Page, who: { first: string; last: string; email: string }) {
  await p.locator("#pa-first").fill(who.first);
  await p.locator("#pa-last").fill(who.last);
  await p.locator("#pa-email").fill(who.email);
  await p.getByRole("button", { name: "Dodaj i wyślij bilet" }).click();
}

test("partner bez przydzielonych miejsc widzi informację zamiast formularza", async ({ browser }) => {
  await createData();
  const ctx = await browser.newContext(NO_SESSION);
  const p = await ctx.newPage();
  await loginWithMagicLink(p, "/partner/login", PARTNER_EMAIL);
  await expect(p).toHaveURL(new RegExp(`/partner/${data.partnerId}`));
  await ctx.storageState({ path: PARTNER_STATE });

  await p.goto(`/partner/${data.partnerId}?tab=bilety`);
  await expect(p.getByRole("tab", { name: /Bilety partnera/ })).toHaveAttribute("aria-selected", "true");
  await expect(p.getByText("Organizator nie przydzielił Ci jeszcze miejsc.")).toBeVisible();
  await expect(p.locator("#pa-email")).toHaveCount(0);
  await ctx.close();
});

test("organizator ustawia limit osób partnera", async ({ page }) => {
  await loginWithMagicLink(page, "/login", state().organizerEmail);
  await expect(page).toHaveURL(/\/admin/);
  await page.context().storageState({ path: ORGANIZER_STATE });

  await page.goto(partnerAdminUrl());
  const panel = adminPanel(page);
  await expect(panel.getByText("Partner nie dodał jeszcze nikogo.")).toBeVisible();
  await panel.locator("#attendee-quota").fill("2");
  await panel.getByRole("button", { name: "Zapisz limit" }).click();
  await expect(panel.getByText("Zapisano. Partner może dodać do 2 os.")).toBeVisible();

  const { data: partner } = await admin().from("partners").select("attendee_quota").eq("id", data.partnerId).single();
  expect(partner?.attendee_quota).toBe(2);
});

test("partner dodaje osobę — od razu zatwierdzona, mail „Bilet partnera” z QR i informacją o partnerze", async ({ browser }) => {
  const { ctx, page: p } = await partnerPage(browser);
  await p.goto(`/partner/${data.partnerId}?tab=bilety`);
  await expect(p.getByTestId("partner-attendee-quota")).toHaveText("0 z 2");

  await addPerson(p, ANNA);
  await expect(p.getByText("Dodano. Bilet z kodem QR wyślemy na podany adres.")).toBeVisible();
  await expect(p.getByTestId("partner-attendee-quota")).toHaveText("1 z 2");
  await expect(p.getByText(`${ANNA.first} ${ANNA.last}`)).toBeVisible();

  const mail = await waitForAppMail(ANNA.email, /Bilet partnera:/);
  expect(mail.attachments.map((a) => a.filename)).toContain("kod-qr-wejscie.png");
  expect(mail.html).toContain("Bilet partnera:");
  expect(mail.html).toContain(PARTNER_NAME);
  expect(mail.html).toContain("przekazał(a) Ci bilet na");
  expect(mail.html).not.toContain("Potwierdzenie rejestracji");
  // RODO: organizator jako administrator danych (nazwa i kontakt albo odesłanie do strony wydarzenia).
  expect(mail.html).toContain("Administratorem tych danych jest organizator wydarzenia");

  await expect
    .poll(async () => (await partnerAttendees()).find((a) => a.email === ANNA.email)?.ticket_sent_at ?? null, {
      message: "ticket_sent_at po wysyłce z kolejki",
    })
    .not.toBeNull();
  const anna = (await partnerAttendees()).find((a) => a.email === ANNA.email);
  expect(anna).toMatchObject({ status: "approved", partner_id: data.partnerId, networking_visible: false, imported_at: null });

  // Bilet partnera nie tworzy zamówień ani biletów sprzedaży.
  const { data: tickets } = await admin().from("tickets").select("id").eq("attendee_id", anna!.id);
  expect(tickets ?? []).toHaveLength(0);

  // Po odświeżeniu: „Bilet wysłany: …”.
  await p.reload();
  await expect(p.locator("li", { hasText: ANNA.email }).getByText(/Bilet wysłany:/)).toBeVisible();
  await ctx.close();
});

test("ten sam adres: „już na Twojej liście”; adres zapisany inną drogą: neutralny komunikat", async ({ browser }) => {
  const { ctx, page: p } = await partnerPage(browser);
  await p.goto(`/partner/${data.partnerId}?tab=bilety`);

  await addPerson(p, { ...ANNA, email: ANNA.email.toUpperCase() });
  await expect(p.getByText("Ta osoba jest już na Twojej liście.")).toBeVisible();

  await addPerson(p, { first: "Ktoś", last: "Inny", email: REGULAR.email });
  await expect(p.getByText("Tej osoby nie można dodać. Jeśli jest już zapisana na wydarzenie, ma swój bilet.")).toBeVisible();
  await expect(p.getByText(REGULAR.last)).toHaveCount(0);

  const rows = await partnerAttendees();
  expect(rows).toHaveLength(1);
  const { data: regular } = await admin().from("attendees").select("partner_id").eq("event_id", data.eventId).eq("email", REGULAR.email).single();
  expect(regular?.partner_id, "zwykły uczestnik nie został przypisany do partnera").toBeNull();
  await ctx.close();
});

test("limit blokuje nadmiar — równoległe dodania na ostatnie miejsce: wygrywa dokładnie jedno", async ({ browser }) => {
  const { ctx, page: p } = await partnerPage(browser);
  await p.goto(`/partner/${data.partnerId}?tab=bilety`);
  await expect(p.getByTestId("partner-attendee-quota")).toHaveText("1 z 2");

  // Trzy dodania naraz (np. dwie karty i druga osoba od partnera) na jedno wolne miejsce.
  const results = await Promise.all(CONTENDERS.map((c) => addViaRpc(c)));
  for (const r of results) if (r.error) throw new Error(`[45] równoległe dodanie: ${r.error.message}`);
  const outcomes = results.map((r) => r.data as { result: string; attendee_id?: string; used?: number; quota?: number });
  expect(outcomes.filter((o) => o.result === "added"), "dokładnie jedno dodanie wygrywa").toHaveLength(1);
  expect(outcomes.filter((o) => o.result === "quota"), "pozostałe: limit").toHaveLength(CONTENDERS.length - 1);
  const winnerIdx = outcomes.findIndex((o) => o.result === "added");
  expect(outcomes[winnerIdx]).toMatchObject({ used: 2, quota: 2 });
  data.parallel = CONTENDERS[winnerIdx];
  data.parallelId = outcomes[winnerIdx].attendee_id!;

  // Pełny limit: adres zapisany inną drogą daje ten sam wynik co nowy adres (bez wyroczni zapisów).
  const registered = await addViaRpc({ first: "Ktoś", last: "Inny", email: REGULAR.email });
  const fresh = await addViaRpc({ first: "Ktoś", last: "Nowy", email: `nikt.45.${RUN}@e2e.test` });
  expect((registered.data as { result: string }).result).toBe("quota");
  expect((fresh.data as { result: string }).result).toBe("quota");

  // Strona nieaktualna (1 z 2): akcja i tak odrzuca nadmiar.
  await addPerson(p, BARTEK);
  await expect(p.getByText("Wykorzystano wszystkie miejsca przydzielone przez organizatora.")).toBeVisible();
  expect((await partnerAttendees()).map((a) => a.email).sort()).toEqual([ANNA.email, data.parallel.email].sort());

  await p.reload();
  await expect(p.getByTestId("partner-attendee-quota")).toHaveText("2 z 2");
  // Formularz zostaje (żeby komunikat wyniku nie znikał po zajęciu ostatniego miejsca), ale jest wyłączony.
  await expect(p.getByRole("button", { name: "Dodaj i wyślij bilet" })).toBeDisabled();
  await ctx.close();
});

test("recepcja melduje osobę partnera; organizator widzi „Od partnera” na liście uczestników", async ({ browser }) => {
  const { ctx, page } = await organizerPage(browser);
  await page.goto(`/admin/events/${data.eventId}/reception`);
  const row = page.locator("div.rounded-lg.border", { hasText: `${ANNA.first} ${ANNA.last}` });
  await expect(row).toBeVisible();
  await row.getByRole("button", { name: "Zamelduj" }).click();
  await expect(row.getByRole("button", { name: "Cofnij zameldowanie" })).toBeVisible();
  await expect
    .poll(async () => (await partnerAttendees()).find((a) => a.email === ANNA.email)?.checked_in_at ?? null)
    .not.toBeNull();

  await page.goto(`/admin/events/${data.eventId}/attendees`);
  const card = page.locator("li", { hasText: ANNA.email });
  await expect(card.getByText(`Od partnera: ${PARTNER_NAME}`)).toBeVisible();
  await page.getByLabel("Tylko od partnerów (bilety partnera)").check();
  await expect(page.locator("li", { hasText: REGULAR.email })).toHaveCount(0);
  await expect(page.locator("li", { hasText: data.parallel.email })).toBeVisible();

  await page.goto(partnerAdminUrl());
  const panel = adminPanel(page);
  await expect(panel.getByText("2 z 2")).toBeVisible();
  await expect(panel.locator("li", { hasText: ANNA.email }).getByText("Na miejscu", { exact: true })).toBeVisible();
  await ctx.close();
});

test("partner usuwa niezameldowaną osobę (miejsce wraca, wiersz zostaje jako odrzucony); zameldowanej nie da się usunąć", async ({ browser }) => {
  const { ctx, page: p } = await partnerPage(browser);
  await p.goto(`/partner/${data.partnerId}?tab=bilety`);

  const anna = p.locator("li", { hasText: ANNA.email });
  await expect(anna.getByText("Na miejscu", { exact: true })).toBeVisible();
  await expect(anna.getByRole("button", { name: /^Usuń:/ })).toHaveCount(0);

  const parallel = p.locator("li", { hasText: data.parallel.email });
  p.once("dialog", (d) => d.accept());
  await parallel.getByRole("button", { name: `Usuń: ${data.parallel.first} ${data.parallel.last}` }).click();
  await expect(p.getByText("Usunięto. Miejsce wróciło do puli.")).toBeVisible();
  await expect(p.locator("li", { hasText: data.parallel.email })).toHaveCount(0);
  await expect(p.getByTestId("partner-attendee-quota")).toHaveText("1 z 2");

  // Bez DELETE: dane osoby (zgody u innych partnerów, wiadomości, kontakty) nie znikają kaskadą FK.
  const { data: removed } = await admin().from("attendees").select("id, status").eq("id", data.parallelId);
  expect(removed ?? []).toEqual([{ id: data.parallelId, status: "rejected" }]);
  expect((await partnerAttendees()).map((a) => a.email)).toEqual([ANNA.email]);
  await ctx.close();
});

test("limit planu w add_partner_attendee: pełne wydarzenie → plan_limit, bez nowego wiersza", async () => {
  const { count, error } = await admin()
    .from("attendees")
    .select("id", { count: "exact", head: true })
    .eq("event_id", data.eventId)
    .neq("status", "rejected");
  if (error) throw new Error(error.message);
  const before = count ?? 0;
  expect(before).toBeGreaterThan(0);

  // Partner ma wolne miejsce (1 z 2), ale wydarzenie osiągnęło limit planu.
  const full = await addViaRpc(BARTEK, before);
  if (full.error) throw new Error(full.error.message);
  expect(full.data).toMatchObject({ result: "plan_limit" });
  // Limit planu sprawdzany przed adresem w wydarzeniu: adres zapisany inną drogą — ten sam wynik.
  const registered = await addViaRpc({ first: "Ktoś", last: "Inny", email: REGULAR.email }, before);
  expect(registered.data).toMatchObject({ result: "plan_limit" });

  const { count: after } = await admin()
    .from("attendees")
    .select("id", { count: "exact", head: true })
    .eq("event_id", data.eventId)
    .neq("status", "rejected");
  expect(after).toBe(before);
  expect((await partnerAttendees()).map((a) => a.email)).not.toContain(BARTEK.email);
});
