import { beforeEach, describe, expect, it, vi } from "vitest";

// Poprawki z raportu testów (20.11): właściciel przy akcjach wydarzenia, usuwanie zdjęć galerii,
// ponawianie weryfikacji P24, treść strony powitalnej jako tekst. Bez bazy: atrapy klientów.

const calls = { vercel: [] as string[], storageRemove: [] as string[][], orderUpdates: [] as unknown[], rpc: [] as string[], userClient: 0 };
/** Wynik RPC w atrapie klienta admina (domyślnie: brak funkcji — ścieżka sprzed migracji). */
const rpcResult = { value: { data: null, error: { code: "PGRST202" } } as { data: unknown; error: unknown } };
const own = { event: null as null | Record<string, unknown> };
const vercel = {
  add: { ok: true } as Record<string, unknown>,
  status: null as unknown,
};

vi.mock("@/lib/events", () => ({
  getOwnEvent: async () => own.event,
  parseLines: () => [],
}));
vi.mock("@/lib/vercel-domains", () => ({
  // Opóźnienie jak przy prawdziwym API: test widzi, czy akcja czeka na wynik.
  addDomain: async (h: string) => (await new Promise((r) => setTimeout(r, 20)), calls.vercel.push(`add ${h}`), vercel.add),
  removeDomain: async (h: string) => (await new Promise((r) => setTimeout(r, 20)), calls.vercel.push(`remove ${h}`), { ok: true }),
  getDomainStatus: async () => vercel.status,
  vercelDomainsConfigured: () => !!(process.env.VERCEL_API_TOKEN && process.env.VERCEL_PROJECT_ID),
}));
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => {
    calls.userClient++;
    const b: Record<string, unknown> = {};
    for (const m of ["select", "update", "eq", "in", "is"]) b[m] = () => b;
    b.maybeSingle = async () => ({ data: { slug: "cudzy", status: "published", name: "X", organization_id: "o" }, error: null });
    b.then = (done: (v: unknown) => unknown) => Promise.resolve({ data: [{ id: "e", slug: "cudzy", organization_id: "o" }], error: null }).then(done);
    return { from: () => b };
  },
}));
vi.mock("@/lib/entitlements", () => ({
  featureGate: async () => ({ ok: true }),
  hasFeature: async () => true,
}));
vi.mock("@/lib/orders", () => ({ getPaidOrderCount: async () => 0 }));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("next/navigation", () => ({ redirect: () => { throw new Error("NEXT_REDIRECT"); } }));

const section = { content: { images: [{ storage_path: "ev1/sec1/1.webp" }] } };
const order = { id: "o1", event_id: "ev1", status: "pending", total_amount: 100, buyer_name: "Jan Nowak", buyer_email: "j@x.pl", p24_session_id: "s1" };
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    from: (table: string) => {
      const b: Record<string, unknown> = {};
      for (const m of ["select", "eq", "in", "is"]) b[m] = () => b;
      b.update = (v: unknown) => (calls.orderUpdates.push({ table, v }), b);
      b.maybeSingle = async () => ({
        data: table === "event_sections" ? section : table === "orders" ? order : table === "events" ? { id: "ev1", organization_id: "org" } : null,
        error: null,
      });
      b.then = (done: (v: unknown) => unknown) => Promise.resolve({ data: null, error: null }).then(done);
      return b;
    },
    storage: { from: () => ({ remove: async (paths: string[]) => (calls.storageRemove.push(paths), {}) }) },
    rpc: async (fn: string) => (calls.rpc.push(fn), rpcResult.value),
  }),
}));

const verify = { result: { ok: false, error: "P24 HTTP 503", retryable: true } as Record<string, unknown> };
vi.mock("@/lib/p24", () => ({
  getPaymentConfig: async () => ({ crc: "crc" }),
  computeNotifySign: () => "sig",
  verifyTransaction: async () => verify.result,
}));
vi.mock("@/lib/email/outbox", () => ({ queueAttendeeEmail: async () => {} }));
vi.mock("sharp", () => ({ default: () => ({}) }));

const eventActions = await import("@/app/(organizer)/admin/events/[eventId]/actions");
const sectionActions = await import("@/app/(organizer)/admin/events/[eventId]/content/event-sections-actions");
const webhook = await import("@/app/api/p24/webhook/route");
const { templateToPlainText } = await import("@/lib/message-templates");

beforeEach(() => {
  calls.vercel = [];
  calls.storageRemove = [];
  calls.orderUpdates = [];
  calls.rpc = [];
  rpcResult.value = { data: null, error: { code: "PGRST202" } };
  calls.userClient = 0;
  own.event = null;
  vercel.add = { ok: true };
  vercel.status = null;
  section.content.images = [{ storage_path: "ev1/sec1/1.webp" }];
  process.env.VERCEL_API_TOKEN = "t";
  process.env.VERCEL_PROJECT_ID = "p";
});

describe("akcje wydarzenia wymagają właściciela", () => {
  it("cudze wydarzenie: bez zmian w bazie i bez wywołań Vercela", async () => {
    expect(await eventActions.unpublishEvent("cudzy")).toMatchObject({ status: "error" });
    expect(await eventActions.softDeleteEvent("cudzy", "X")).toMatchObject({ status: "error" });
    expect(await eventActions.retrySubdomain("cudzy")).toBe("error");
    await expect(eventActions.publishEvent("cudzy")).rejects.toThrow();
    await expect(eventActions.startEvent("cudzy")).rejects.toThrow();
    await expect(eventActions.completeEvent("cudzy")).rejects.toThrow();
    const fd = new FormData();
    expect(await eventActions.updateEvent("cudzy", { status: "idle" }, fd)).toMatchObject({ status: "error" });
    expect(await eventActions.uploadEventLogo("cudzy", { status: "idle" }, fd)).toMatchObject({ status: "error" });
    expect(await eventActions.uploadEventBadgeBg("cudzy", { status: "idle" }, fd)).toMatchObject({ status: "error" });
    expect(calls.vercel).toEqual([]);
    expect(calls.userClient).toBe(0);
  });

  it("własne wydarzenie: cofnięcie publikacji zdejmuje subdomenę przed zakończeniem akcji", async () => {
    own.event = { id: "e" };
    expect(await eventActions.unpublishEvent("e")).toEqual({ status: "success" });
    expect(calls.vercel).toEqual(["remove cudzy.eventro.pl"]);
  });

  it("„Ponów”: stan po kliknięciu zgodny z tym, co faktycznie jest w Vercelu", async () => {
    own.event = { id: "e" };
    vercel.status = { name: "cudzy.eventro.pl", verified: true };
    expect(await eventActions.retrySubdomain("e")).toBe("activating"); // świeżo dodana: certyfikat w drodze
    vercel.add = { ok: true, alreadyExists: true };
    expect(await eventActions.retrySubdomain("e")).toBe("active");
    vercel.status = "missing"; // „już istnieje”, ale nie w tym projekcie
    expect(await eventActions.retrySubdomain("e")).toBe("error");
    vercel.add = { ok: false, error: "limit" };
    expect(await eventActions.retrySubdomain("e")).toBe("error");
  });

  it("publikacja kończy się dopiero po dodaniu subdomeny (wywołanie nie przepada po odpowiedzi)", async () => {
    own.event = { id: "e" };
    await eventActions.publishEvent("e");
    expect(calls.vercel).toEqual(["add cudzy.eventro.pl"]);
  });
});

describe("usuwanie zdjęcia z galerii sekcji", () => {
  beforeEach(() => {
    own.event = { id: "ev1", organization_id: "org" };
  });

  it("plik z tej sekcji jest usuwany", async () => {
    await sectionActions.removeGaleriaImage("ev1", "sec1", "ev1/sec1/1.webp");
    expect(calls.storageRemove).toEqual([["ev1/sec1/1.webp"]]);
  });

  it("ścieżka spoza sekcji (np. innego wydarzenia) nie trafia do Storage", async () => {
    await sectionActions.removeGaleriaImage("ev1", "sec1", "ev2/sec9/obce.webp");
    section.content.images = [{ storage_path: "ev2/sec9/obce.webp" }];
    await sectionActions.removeGaleriaImage("ev1", "sec1", "ev2/sec9/obce.webp");
    expect(calls.storageRemove).toEqual([]);
  });
});

describe("webhook P24", () => {
  const notify = () =>
    webhook.POST(
      new Request("https://eventro.pl/api/p24/webhook", {
        method: "POST",
        body: JSON.stringify({ sessionId: "s1", sign: "sig", amount: 100, orderId: 7, merchantId: 1, posId: 1, originAmount: 100, currency: "PLN", methodId: 1, statement: "x" }),
      }) as never,
    );

  it("chwilowy błąd weryfikacji: 503 do ponowienia, zamówienie nietknięte", async () => {
    verify.result = { ok: false, error: "P24 HTTP 503", retryable: true };
    const res = await notify();
    expect(res.status).toBe(503);
    expect(calls.orderUpdates).toEqual([]);
  });

  it("odmowa P24 (płatność nieudana): anulowanie i zwolnienie miejsc jedną funkcją SQL", async () => {
    verify.result = { ok: true, data: { status: "failed" } };
    rpcResult.value = { data: 1, error: null };
    const res = await notify();
    expect(res.status).toBe(200);
    expect(calls.rpc).toEqual(["cancel_pending_order_release"]);
    expect(calls.orderUpdates).toEqual([]);
  });

  it("odmowa P24 przed migracją (brak funkcji): zamówienie anulowane jak dotąd", async () => {
    verify.result = { ok: true, data: { status: "failed" } };
    const res = await notify();
    expect(res.status).toBe(200);
    expect(calls.orderUpdates).toEqual([{ table: "orders", v: { status: "cancelled", p24_order_id: "7" } }]);
  });
});

describe("strona powitalna: treść szablonu jako tekst", () => {
  it("znaczniki i skrypty nie przechodzą, tekst i nowe linie zostają", () => {
    expect(templateToPlainText('Cześć <b>Jan</b>!<br>Do zobaczenia<script>alert(1)</script>')).toBe(
      "Cześć Jan!\nDo zobaczeniaalert(1)",
    );
    expect(templateToPlainText("<img src=x onerror=alert(1)>Tekst")).toBe("Tekst");
  });

  it("encje z podstawionych zmiennych wracają do zwykłych znaków", () => {
    expect(templateToPlainText("Firma &quot;A&amp;B&quot; &lt;3")).toBe('Firma "A&B" <3');
  });
});
