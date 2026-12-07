import { expect, test, type Browser, type Page } from "@playwright/test";
import { admin, loginWithMagicLink, state } from "../helpers";

// Statystyki strony wydarzenia: odsłony z UTM i bez, rejestracja przypisana do źródła z tego samego dnia,
// pominięte: roboty, podgląd organizatora (?preview=1) i „Do Not Track”. Organizator widzi zestawienie.

test.use({ storageState: { cookies: [], origins: [] } });

const RUN = Date.now().toString(36);
const CHROME = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
const IPHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1";

async function visit(browser: Browser, userAgent: string, url: string, extra: Record<string, unknown> = {}): Promise<Page> {
  const ctx = await browser.newContext({ userAgent, ...extra });
  const page = await ctx.newPage();
  const beacon = page.waitForRequest((r) => r.url().endsWith("/visit") && r.method() === "POST", { timeout: 10_000 }).catch(() => null);
  await page.goto(url);
  await beacon;
  return page;
}

test("odwiedziny i rejestracje ze strony w statystykach organizatora", async ({ browser }) => {
  test.setTimeout(120_000);
  const db = admin();
  const { data: open } = await db.from("events").select("organization_id, starts_at, ends_at").eq("id", state().events.open.id).single();
  const slug = `e2e-stat-${RUN}`;
  const { data: ev, error } = await db
    .from("events")
    .insert({
      organization_id: open!.organization_id,
      name: `E2E Statystyki ${RUN}`,
      slug,
      status: "published",
      timezone: "Europe/Warsaw",
      starts_at: open!.starts_at,
      ends_at: open!.ends_at,
      requires_approval: false,
    })
    .select("id")
    .single();
  if (error) throw new Error(error.message);

  // Osoba A: wejście z newslettera (UTM), potem agenda (bez biletu wraca na stronę główną)
  // i rejestracja (ekran potwierdzenia).
  const a = await visit(browser, CHROME, `/e/${slug}?utm_source=newsletter&utm_campaign=zapowiedz`);
  const agendaBeacon = a.waitForRequest((r) => r.url().endsWith("/visit"));
  await a.goto(`/e/${slug}/agenda`);
  await agendaBeacon;
  const regBeacon = a.waitForRequest((r) => r.url().endsWith("/visit"));
  await a.goto(`/e/${slug}/welcome?name=Ala&status=approved`);
  await regBeacon;

  // Osoba B: telefon, wejście z LinkedIn.
  await visit(browser, IPHONE, `/e/${slug}`, { extraHTTPHeaders: { referer: "https://www.linkedin.com/feed/" } });

  // Pomijane: robot, podgląd organizatora, „Do Not Track”.
  await visit(browser, "Googlebot/2.1 (+http://www.google.com/bot.html)", `/e/${slug}`);
  await visit(browser, CHROME.replace("131", "130"), `/e/${slug}?preview=1`);
  const dntCtx = await browser.newContext({ userAgent: CHROME.replace("131", "129") });
  await dntCtx.addInitScript(() => Object.defineProperty(Navigator.prototype, "doNotTrack", { get: () => "1" }));
  await (await dntCtx.newPage()).goto(`/e/${slug}`);

  // Odsłony: A — dwie (newsletter, potem powrót z agendy), B — jedna. Robot, podgląd i „Do Not Track” pominięte.
  await expect
    .poll(async () => (await db.from("event_page_visits").select("kind", { count: "exact", head: true }).eq("event_id", ev.id)).count, {
      timeout: 10_000,
    })
    .toBeGreaterThanOrEqual(4);
  await new Promise((r) => setTimeout(r, 1500));
  const { data: rows } = await db.from("event_page_visits").select("kind, page, source, campaign, device").eq("event_id", ev.id);
  expect(rows?.filter((r) => r.kind === "view").map((r) => r.page).sort()).toEqual(["home", "home", "home"]);
  expect(rows?.find((r) => r.source === "newsletter")?.campaign).toBe("zapowiedz");
  expect(rows?.find((r) => r.source === "linkedin")?.device).toBe("mobile");
  expect(rows?.some((r) => r.kind === "registration" && r.page === "welcome")).toBe(true);

  // Organizator: zestawienie z rejestracją przypisaną do newslettera.
  const ctx = await browser.newContext();
  const org = await ctx.newPage();
  await loginWithMagicLink(org, "/login", state().organizerEmail);
  await org.goto(`/admin/events/${ev.id}/statystyki?zakres=7`);
  await expect(org.getByRole("heading", { name: "Statystyki strony" })).toBeVisible();
  const tile = (label: string) => org.getByRole("listitem").filter({ hasText: label }).first();
  await expect(tile("Rejestracje ze strony")).toContainText("1");
  const newsletter = org.getByRole("row").filter({ hasText: "newsletter" });
  await expect(newsletter.getByRole("cell").nth(2)).toHaveText("1");
  await expect(org.getByRole("row").filter({ hasText: "LinkedIn" })).toBeVisible();
  await expect(org.getByRole("listitem").filter({ hasText: "zapowiedz" })).toBeVisible();
  await expect(org.getByText("Odwiedzający dziennie")).toBeVisible();
});
