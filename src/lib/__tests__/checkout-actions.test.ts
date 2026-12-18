import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createCheckoutDbMock } from "./helpers/checkout-db-mock";

// Kasa biletowa: bilet darmowy przy wydarzeniu z zatwierdzaniem, rabat 100% bez bramki płatności,
// licznik kodu rabatowego dopiero po płatności, dane kupującego zapisane na zamówieniu.

const db = createCheckoutDbMock();
// Maile idą przez kolejkę (queueAttendeeEmail) — „wysłany” = zakolejkowany danego rodzaju.
type QueuedJob = { kind: string; eventId: string; attendeeId: string; to: string; templateType?: string };
const mail = {
  confirmation: vi.fn(async (_job: QueuedJob) => {}),
  pending: vi.fn(async (_job: QueuedJob) => {}),
};
const p24 = {
  getPaymentConfig: vi.fn(async () => ({ enabled: true, sandbox: true, crc: "c" }) as Record<string, unknown> | null),
  registerTransaction: vi.fn(async () => ({ ok: true, data: { token: "tok" } })),
};
const duplicate = { message: null as string | null };
const cookieSets: { name: string; value: string }[] = [];
const limitCalls: unknown[] = [];

vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => db.client }));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => ({}) }));
vi.mock("@/lib/email/outbox", () => ({
  queueAttendeeEmail: (job: QueuedJob) =>
    job.kind === "attendee_pending" ? mail.pending(job) : mail.confirmation(job),
}));
vi.mock("@/lib/entitlements", () => ({
  ATTENDEE_LIMIT_MESSAGE: "limit",
  hasFeature: async () => true,
  isAttendeeLimitReached: async (_event: unknown, options?: unknown) => {
    limitCalls.push(options);
    return false;
  },
}));
const duplicateChecks = vi.fn(async () => duplicate.message);
const DUPLICATE_FALLBACK = "Ten adres jest już zarejestrowany (domyślny komunikat).";
const UNIQUE_EMAIL_ERROR = {
  code: "23505",
  message: 'duplicate key value violates unique constraint "attendees_event_email_active_key"',
  details: "Key (event_id, lower(btrim(email)))=(ev1, anna@example.com) already exists.",
};
vi.mock("@/lib/duplicate-registration", () => ({
  DUPLICATE_REGISTRATION_ERROR_MESSAGE: DUPLICATE_FALLBACK,
  handleDuplicateRegistration: () => duplicateChecks(),
  isActiveEmailConflict: (e: { code?: string; message?: string; details?: string } | null) =>
    e?.code === "23505" && `${e.message ?? ""} ${e.details ?? ""}`.includes("attendees_event_email_active_key"),
}));
// Limit prób rejestracji: domyślnie przepuszcza (osobny rpc nie miesza się do list db.rpcCalls).
type RateLimitArgs = { eventId: string; email: string; headers: Pick<Headers, "get"> };
const rateLimitCheck = vi.fn(async (_p: RateLimitArgs) => true);
vi.mock("@/lib/registration-rate-limit", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/registration-rate-limit")>()),
  checkRegistrationRateLimit: (p: RateLimitArgs) => rateLimitCheck(p),
}));
vi.mock("@/lib/p24", () => ({
  getPaymentConfig: () => p24.getPaymentConfig(),
  registerTransaction: () => p24.registerTransaction(),
  getP24BaseUrl: () => "https://sandbox.przelewy24.pl",
}));
vi.mock("next/headers", () => ({
  headers: async () => new Headers({ origin: "https://eventro.pl" }),
  cookies: async () => ({
    set: (name: string, value: string) => void cookieSets.push({ name, value }),
  }),
}));
vi.mock("next/navigation", () => ({
  redirect: (url: string) => {
    throw Object.assign(new Error("NEXT_REDIRECT"), { url });
  },
}));

const { completeFreeCheckout, startPaidCheckout } = await import(
  "@/app/(participant)/e/[slug]/checkout/actions"
);
const { TRANSIENT_MESSAGE } = await import("@/lib/db-errors");
const DB_TIMEOUT = { code: "57014", message: "canceling statement due to statement timeout" };
const TRANSIENT = { status: "error", message: TRANSIENT_MESSAGE, retryable: true };
const registrationRateLimit = await vi.importActual<typeof import("@/lib/registration-rate-limit")>(
  "@/lib/registration-rate-limit",
);
const RATE_LIMITED = {
  status: "error",
  message: registrationRateLimit.REGISTRATION_RATE_LIMITED_MESSAGE,
  retryable: true,
};

const baseEvent = {
  id: "ev1",
  slug: "konf",
  name: "Konf",
  organization_id: "org1",
  status: "published",
  registration_open: true,
  requires_approval: false,
};
let event: Record<string, unknown>;
let ticketType: Record<string, unknown>;
let discountCode: Record<string, unknown> | null;

beforeEach(() => {
  db.reset();
  mail.confirmation.mockClear();
  mail.pending.mockClear();
  p24.getPaymentConfig.mockClear();
  p24.registerTransaction.mockClear();
  duplicate.message = null;
  duplicateChecks.mockClear();
  rateLimitCheck.mockReset();
  rateLimitCheck.mockImplementation(async () => true);
  cookieSets.length = 0;
  event = { ...baseEvent };
  ticketType = { id: "tt1", price: 0, quantity_total: 10, sales_start: null, sales_end: null };
  discountCode = null;
  db.results["events:select"] = () => ({ data: event, error: null });
  db.results["ticket_types:select"] = () => ({ data: ticketType, error: null });
  db.results["discount_codes:select"] = () => ({ data: discountCode, error: null });
});

function form(extra: Record<string, string> = {}) {
  const fd = new FormData();
  fd.set("first_name", "Anna Maria");
  fd.set("last_name", "Kowalska-Nowak");
  fd.set("email", "anna@example.com");
  fd.set("gdpr_consent", "1");
  for (const [k, v] of Object.entries(extra)) fd.set(k, v);
  return fd;
}

async function catchRedirect(p: Promise<unknown>): Promise<{ url?: string; result?: unknown }> {
  try {
    return { result: await p };
  } catch (e) {
    return { url: (e as { url?: string }).url };
  }
}

describe("bilet darmowy", () => {
  it("wydarzenie z zatwierdzaniem: uczestnik oczekujący, mail o oczekiwaniu, bez QR", async () => {
    event.requires_approval = true;
    const { url } = await catchRedirect(completeFreeCheckout("ev1", "konf", "tt1", { status: "idle" }, form()));
    const [attendee] = db.inserts("attendees");
    expect(attendee.status).toBe("pending");
    expect(mail.pending).toHaveBeenCalledTimes(1);
    expect(mail.pending.mock.calls[0][0]).toMatchObject({ kind: "attendee_pending", eventId: "ev1", attendeeId: "attendees-new" });
    expect(mail.confirmation).not.toHaveBeenCalled();
    expect(url).toContain("/welcome?name=Anna%20Maria&status=pending");
  });

  it("wydarzenie bez zatwierdzania: uczestnik zatwierdzony i bilet z QR (jak dotąd)", async () => {
    const { url } = await catchRedirect(completeFreeCheckout("ev1", "konf", "tt1", { status: "idle" }, form()));
    expect(db.inserts("attendees")[0].status).toBe("approved");
    expect(mail.confirmation).toHaveBeenCalledTimes(1);
    expect(mail.confirmation.mock.calls[0][0]).toMatchObject({
      kind: "attendee_confirmation",
      eventId: "ev1",
      attendeeId: "attendees-new",
      to: "anna@example.com",
      templateType: "registration_confirmed",
    });
    expect(url).toContain("/checkout/success");
  });

  it("równoległa rejestracja tego samego adresu (23505): miejsce oddane, komunikat o duplikacie, bez biletu", async () => {
    // Sprawdzenie przed rezerwacją nie widzi duplikatu; zwycięzca wyścigu zapisuje się przed nami.
    db.results["attendees:insert"] = () => {
      duplicate.message = "Już zarejestrowany — link wysłany.";
      return { data: null, error: UNIQUE_EMAIL_ERROR };
    };
    const errorLog = vi.spyOn(console, "error").mockImplementation(() => {});
    const { url, result } = await catchRedirect(completeFreeCheckout("ev1", "konf", "tt1", { status: "idle" }, form()));
    expect(url).toBeUndefined();
    expect(result).toEqual({ status: "already_registered", message: "Już zarejestrowany — link wysłany." });
    expect(duplicateChecks).toHaveBeenCalledTimes(2);
    expect(db.rpcCalls.map((c) => c.fn)).toEqual(["try_reserve_ticket_quantity", "unreserve_ticket_quantity"]);
    expect(db.inserts("orders")).toHaveLength(0);
    expect(db.inserts("tickets")).toHaveLength(0);
    expect(mail.confirmation).not.toHaveBeenCalled();
    expect(mail.pending).not.toHaveBeenCalled();
    expect(cookieSets).toHaveLength(0);
    expect(JSON.stringify(errorLog.mock.calls)).not.toContain("anna@example.com");
    errorLog.mockRestore();
  });

  it("inny błąd zapisu uczestnika: miejsce oddane, ogólny błąd (jak dotąd)", async () => {
    db.results["attendees:insert"] = () => ({ data: null, error: { code: "23505", message: "attendees_qr_code_token_key" } });
    const { result } = await catchRedirect(completeFreeCheckout("ev1", "konf", "tt1", { status: "idle" }, form()));
    expect(result).toEqual({ status: "error", message: "Nie udało się zarejestrować. Spróbuj ponownie." });
    expect(db.rpcCalls.map((c) => c.fn)).toContain("unreserve_ticket_quantity");
    expect(duplicateChecks).toHaveBeenCalledTimes(1);
  });

  it.each([
    ["order_items", "order_items:insert"],
    ["tickets", "tickets:insert"],
  ])("błąd zapisu %s: pełne sprzątanie, komunikat „spróbuj za chwilę”, bez maila i cookie", async (_name, key) => {
    db.results[key] = () => ({ data: null, error: DB_TIMEOUT });
    const errorLog = vi.spyOn(console, "error").mockImplementation(() => {});
    const { url, result } = await catchRedirect(completeFreeCheckout("ev1", "konf", "tt1", { status: "idle" }, form()));
    expect(url).toBeUndefined();
    expect(result).toEqual(TRANSIENT);
    const deletes = db.calls.filter((c) => c.op === "delete").map((c) => [c.table, c.filters]);
    expect(deletes).toEqual([
      ["orders", [["eq:id", "orders-new"]]],
      ["attendees", [["eq:id", "attendees-new"]]],
    ]);
    expect(db.rpcCalls.map((c) => c.fn)).toEqual(["try_reserve_ticket_quantity", "unreserve_ticket_quantity"]);
    expect(mail.confirmation).not.toHaveBeenCalled();
    expect(mail.pending).not.toHaveBeenCalled();
    expect(cookieSets).toHaveLength(0);
    expect(JSON.stringify(errorLog.mock.calls)).not.toContain("anna@example.com");
    errorLog.mockRestore();
  });

  it("nieudane usunięcie zamówienia przy sprzątaniu: miejsce i uczestnik zostają, komunikat przejściowy", async () => {
    db.results["tickets:insert"] = () => ({ data: null, error: DB_TIMEOUT });
    db.results["orders:delete"] = () => ({ data: null, error: { code: "57014", message: "timeout anna@example.com" } });
    const errorLog = vi.spyOn(console, "error").mockImplementation(() => {});
    const { url, result } = await catchRedirect(completeFreeCheckout("ev1", "konf", "tt1", { status: "idle" }, form()));
    expect(url).toBeUndefined();
    expect(result).toEqual(TRANSIENT);
    expect(db.calls.filter((c) => c.op === "delete").map((c) => c.table)).toEqual(["orders"]);
    expect(db.rpcCalls.map((c) => c.fn)).toEqual(["try_reserve_ticket_quantity"]);
    expect(mail.confirmation).not.toHaveBeenCalled();
    expect(cookieSets).toHaveLength(0);
    // W logu tylko kod błędu, bez treści komunikatu (która może zawierać adres).
    expect(errorLog.mock.calls).toContainEqual(["[checkout] free order cleanup failed:", "57014"]);
    expect(JSON.stringify(errorLog.mock.calls)).not.toContain("anna@example.com");
    errorLog.mockRestore();
  });

  it("błąd zapisu biletu przy puli bez limitu: bez oddawania miejsca, reszta sprzątnięta", async () => {
    ticketType = { ...ticketType, quantity_total: null };
    db.results["tickets:insert"] = () => ({ data: null, error: DB_TIMEOUT });
    const errorLog = vi.spyOn(console, "error").mockImplementation(() => {});
    const { result } = await catchRedirect(completeFreeCheckout("ev1", "konf", "tt1", { status: "idle" }, form()));
    expect(result).toEqual(TRANSIENT);
    expect(db.rpcCalls).toHaveLength(0);
    expect(db.calls.filter((c) => c.op === "delete").map((c) => c.table)).toEqual(["orders", "attendees"]);
    errorLog.mockRestore();
  });
});

describe("bilet płatny z kodem rabatowym 100%", () => {
  beforeEach(() => {
    ticketType = { id: "tt1", price: 4999, quantity_total: 10, sales_start: null, sales_end: null };
    discountCode = { id: "dc1", kind: "percent", value: 100, max_uses: 5, uses_count: 0, ticket_type_id: null, valid_from: null, valid_until: null };
  });

  it("zamówienie bez płatności: bez Przelewy24, kod zużyty atomowo, bilet wystawiony", async () => {
    const { url } = await catchRedirect(
      startPaidCheckout("ev1", "konf", "tt1", { status: "idle" }, form({ discount_code: "prelegent", marketing_consent: "on" })),
    );
    expect(url).toContain("/checkout/success");
    expect(p24.registerTransaction).not.toHaveBeenCalled();
    expect(p24.getPaymentConfig).not.toHaveBeenCalled();
    expect(db.rpcCalls.map((c) => c.fn)).toEqual(["try_use_discount_code", "try_reserve_ticket_quantity"]);
    const [order] = db.inserts("orders");
    expect(order).toMatchObject({ status: "paid", total_amount: 0, discount_code_id: "dc1", marketing_consent: true });
    expect(db.inserts("order_items")[0]).toMatchObject({ unit_price: 4999, line_total: 0 });
    expect(db.inserts("attendees")[0]).toMatchObject({
      first_name: "Anna Maria",
      last_name: "Kowalska-Nowak",
      marketing_consent: true,
    });
    expect(db.inserts("tickets")).toHaveLength(1);
  });

  it("kod wyczerpany w międzyczasie: błąd, bez uczestnika", async () => {
    db.rpcResults.try_use_discount_code = () => ({ data: false, error: null });
    const { result } = await catchRedirect(
      startPaidCheckout("ev1", "konf", "tt1", { status: "idle" }, form({ discount_code: "prelegent" })),
    );
    expect(result).toEqual({ status: "error", message: "Kod rabatowy wyczerpany." });
    expect(db.inserts("attendees")).toHaveLength(0);
  });

  it("brak miejsc: użycie kodu oddane", async () => {
    db.rpcResults.try_reserve_ticket_quantity = () => ({ data: false, error: null });
    const { result } = await catchRedirect(
      startPaidCheckout("ev1", "konf", "tt1", { status: "idle" }, form({ discount_code: "prelegent" })),
    );
    expect((result as { status: string }).status).toBe("error");
    expect(db.rpcCalls.map((c) => c.fn)).toContain("release_discount_code_use");
  });

  it("błąd zapisu pozycji zamówienia: sprzątanie i oddane użycie kodu, komunikat „spróbuj za chwilę”", async () => {
    db.results["order_items:insert"] = () => ({ data: null, error: DB_TIMEOUT });
    const errorLog = vi.spyOn(console, "error").mockImplementation(() => {});
    const { url, result } = await catchRedirect(
      startPaidCheckout("ev1", "konf", "tt1", { status: "idle" }, form({ discount_code: "prelegent" })),
    );
    expect(url).toBeUndefined();
    expect(result).toEqual(TRANSIENT);
    expect(db.rpcCalls.map((c) => c.fn)).toEqual([
      "try_use_discount_code",
      "try_reserve_ticket_quantity",
      "unreserve_ticket_quantity",
      "release_discount_code_use",
    ]);
    expect(db.calls.filter((c) => c.op === "delete").map((c) => c.table)).toEqual(["orders", "attendees"]);
    expect(mail.confirmation).not.toHaveBeenCalled();
    expect(cookieSets).toHaveLength(0);
    errorLog.mockRestore();
  });

  it("nieudane usunięcie zamówienia: użycie kodu, miejsce i uczestnik zostają, komunikat przejściowy", async () => {
    db.results["order_items:insert"] = () => ({ data: null, error: DB_TIMEOUT });
    db.results["orders:delete"] = () => ({ data: null, error: DB_TIMEOUT });
    const errorLog = vi.spyOn(console, "error").mockImplementation(() => {});
    const { url, result } = await catchRedirect(
      startPaidCheckout("ev1", "konf", "tt1", { status: "idle" }, form({ discount_code: "prelegent" })),
    );
    expect(url).toBeUndefined();
    expect(result).toEqual(TRANSIENT);
    expect(db.rpcCalls.map((c) => c.fn)).toEqual(["try_use_discount_code", "try_reserve_ticket_quantity"]);
    expect(db.calls.filter((c) => c.op === "delete").map((c) => c.table)).toEqual(["orders"]);
    expect(mail.confirmation).not.toHaveBeenCalled();
    expect(cookieSets).toHaveLength(0);
    errorLog.mockRestore();
  });

  it("wydarzenie z zatwierdzaniem: uczestnik oczekujący jak przy rejestracji", async () => {
    event.requires_approval = true;
    const { url } = await catchRedirect(
      startPaidCheckout("ev1", "konf", "tt1", { status: "idle" }, form({ discount_code: "prelegent" })),
    );
    expect(db.inserts("attendees")[0].status).toBe("pending");
    expect(url).toContain("status=pending");
  });

  it("równoległa rejestracja tego samego adresu (23505): miejsce i użycie kodu oddane, komunikat o duplikacie", async () => {
    // Drugie sprawdzenie też nic nie zwraca (np. awaria zapytania) → domyślny komunikat.
    db.results["attendees:insert"] = () => ({ data: null, error: UNIQUE_EMAIL_ERROR });
    const { url, result } = await catchRedirect(
      startPaidCheckout("ev1", "konf", "tt1", { status: "idle" }, form({ discount_code: "prelegent" })),
    );
    expect(url).toBeUndefined();
    expect(result).toEqual({ status: "already_registered", message: DUPLICATE_FALLBACK });
    expect(db.rpcCalls.map((c) => c.fn)).toEqual([
      "try_use_discount_code",
      "try_reserve_ticket_quantity",
      "unreserve_ticket_quantity",
      "release_discount_code_use",
    ]);
    expect(db.inserts("orders")).toHaveLength(0);
    expect(mail.confirmation).not.toHaveBeenCalled();
  });

  it("adres już zarejestrowany: bez użycia kodu, rezerwacji i zamówienia", async () => {
    duplicate.message = "Już zarejestrowany — link wysłany.";
    const { result } = await catchRedirect(
      startPaidCheckout("ev1", "konf", "tt1", { status: "idle" }, form({ discount_code: "prelegent" })),
    );
    expect(result).toEqual({ status: "already_registered", message: "Już zarejestrowany — link wysłany." });
    expect(db.rpcCalls).toHaveLength(0);
    expect(db.inserts("orders")).toHaveLength(0);
    expect(db.inserts("attendees")).toHaveLength(0);
  });
});

describe("bilet płatny przez Przelewy24", () => {
  beforeEach(() => {
    ticketType = { id: "tt1", price: 4999, quantity_total: 10, sales_start: null, sales_end: null };
    discountCode = { id: "dc1", kind: "percent", value: 20, max_uses: 5, uses_count: 0, ticket_type_id: null, valid_from: null, valid_until: null };
    db.rpcResults.create_pending_order_with_discount = () => ({ data: "order-1", error: null });
  });

  it("start płatności nie zwiększa licznika kodu; zamówienie ma imię, nazwisko i zgodę", async () => {
    const { url } = await catchRedirect(
      startPaidCheckout("ev1", "konf", "tt1", { status: "idle" }, form({ discount_code: "lato", marketing_consent: "on" })),
    );
    expect(url).toContain("/trnRequest/tok");
    expect(db.calls.filter((c) => c.table === "discount_codes" && c.op === "update")).toHaveLength(0);
    expect(db.rpcCalls.map((c) => c.fn)).not.toContain("try_use_discount_code");
    // Zamówienie z kodem powstaje atomowo z kontrolą limitu (jedna transakcja w SQL).
    expect(db.inserts("orders")).toHaveLength(0);
    expect(db.rpcCalls.find((c) => c.fn === "create_pending_order_with_discount")?.args).toEqual({
      p_event_id: "ev1",
      p_discount_code_id: "dc1",
      p_buyer_first_name: "Anna Maria",
      p_buyer_last_name: "Kowalska-Nowak",
      p_buyer_email: "anna@example.com",
      p_marketing_consent: true,
      p_total_amount: 4000,
      p_p24_session_id: expect.stringMatching(/^p24_/),
    });
    expect(db.inserts("order_items")[0]).toMatchObject({ order_id: "order-1", line_total: 4000 });
  });

  it("kod wyczerpany przy tworzeniu zamówienia (równoległy zakup): błąd, miejsce oddane, bez płatności", async () => {
    db.rpcResults.create_pending_order_with_discount = () => ({ data: null, error: null });
    const { result } = await catchRedirect(
      startPaidCheckout("ev1", "konf", "tt1", { status: "idle" }, form({ discount_code: "lato" })),
    );
    expect(result).toEqual({ status: "error", message: "Kod rabatowy wyczerpany." });
    expect(db.rpcCalls.map((c) => c.fn)).toEqual([
      "try_reserve_ticket_quantity",
      "create_pending_order_with_discount",
      "unreserve_ticket_quantity",
    ]);
    expect(db.inserts("order_items")).toHaveLength(0);
    expect(p24.registerTransaction).not.toHaveBeenCalled();
  });

  it.each([
    ["bez kodu", {}],
    ["z kodem częściowym", { discount_code: "lato" }],
  ])("adres już zarejestrowany w wydarzeniu (%s): bez rezerwacji, zamówienia i płatności", async (_label, extra) => {
    duplicate.message = "Już zarejestrowany — link wysłany.";
    limitCalls.length = 0;
    const { url, result } = await catchRedirect(
      startPaidCheckout("ev1", "konf", "tt1", { status: "idle" }, form(extra)),
    );
    expect(url).toBeUndefined();
    expect(result).toEqual({ status: "already_registered", message: "Już zarejestrowany — link wysłany." });
    expect(duplicateChecks).toHaveBeenCalledTimes(1);
    expect(db.rpcCalls).toHaveLength(0);
    expect(db.inserts("orders")).toHaveLength(0);
    expect(db.inserts("order_items")).toHaveLength(0);
    expect(p24.getPaymentConfig).not.toHaveBeenCalled();
    expect(p24.registerTransaction).not.toHaveBeenCalled();
    expect(cookieSets).toHaveLength(0);
    // Sprawdzenie duplikatu przed limitem uczestników (jak przy bilecie darmowym).
    expect(limitCalls).toHaveLength(0);
  });

  it("bez kodu: zamówienie oczekujące wstawiane bezpośrednio, bez funkcji rezerwującej kod", async () => {
    const { url } = await catchRedirect(startPaidCheckout("ev1", "konf", "tt1", { status: "idle" }, form()));
    expect(url).toContain("/trnRequest/tok");
    expect(db.rpcCalls.map((c) => c.fn)).not.toContain("create_pending_order_with_discount");
    expect(db.inserts("orders")[0]).toMatchObject({ status: "pending", total_amount: 4999, discount_code_id: null });
  });

  it("błąd zapisu pozycji zamówienia: zamówienie „failed”, miejsce oddane, bez płatności, komunikat przejściowy", async () => {
    db.results["order_items:insert"] = () => ({ data: null, error: DB_TIMEOUT });
    db.results["orders:update"] = (c) => ({
      data: (c.payload as { status?: string }).status === "failed" ? [{ id: "orders-new" }] : null,
      error: null,
    });
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    const { url, result } = await catchRedirect(startPaidCheckout("ev1", "konf", "tt1", { status: "idle" }, form()));
    expect(url).toBeUndefined();
    expect(result).toEqual(TRANSIENT);
    const failed = db.calls.find(
      (c) => c.table === "orders" && c.op === "update" && (c.payload as { status?: string }).status === "failed",
    );
    // Tylko oczekujące zamówienie (webhook mógł je już rozliczyć).
    expect(failed?.filters).toEqual([
      ["eq:id", "orders-new"],
      ["eq:status", "pending"],
    ]);
    expect(db.rpcCalls).toEqual([
      { fn: "try_reserve_ticket_quantity", args: { p_ticket_type_id: "tt1", p_quantity: 1 } },
      { fn: "unreserve_ticket_quantity", args: { p_ticket_type_id: "tt1", p_quantity: 1 } },
    ]);
    expect(p24.registerTransaction).not.toHaveBeenCalled();
    expect(cookieSets).toHaveLength(0);
    // W logu tylko kod błędu.
    const logged = err.mock.calls.map((c) => c.join(" ")).join("\n");
    expect(logged).toContain("57014");
    expect(logged).not.toContain("anna@example.com");
    expect(logged).not.toContain("statement timeout");
    err.mockRestore();
  });

  it("błąd zapisu pozycji i nieudana zmiana statusu: miejsce zostaje zajęte (bez ryzyka nadsprzedaży)", async () => {
    db.results["order_items:insert"] = () => ({ data: null, error: DB_TIMEOUT });
    db.results["orders:update"] = () => ({ data: null, error: DB_TIMEOUT });
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    const { result } = await catchRedirect(startPaidCheckout("ev1", "konf", "tt1", { status: "idle" }, form()));
    expect(result).toEqual(TRANSIENT);
    expect(db.rpcCalls.map((c) => c.fn)).toEqual(["try_reserve_ticket_quantity"]);
    expect(p24.registerTransaction).not.toHaveBeenCalled();
    err.mockRestore();
  });

  it("błąd zapisu pozycji przy typie bez limitu: zamówienie „failed”, bez oddawania miejsca", async () => {
    ticketType = { ...ticketType, quantity_total: null };
    db.results["order_items:insert"] = () => ({ data: null, error: DB_TIMEOUT });
    db.results["orders:update"] = () => ({ data: [{ id: "orders-new" }], error: null });
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    const { result } = await catchRedirect(startPaidCheckout("ev1", "konf", "tt1", { status: "idle" }, form()));
    expect(result).toEqual(TRANSIENT);
    expect(db.rpcCalls).toHaveLength(0);
    err.mockRestore();
  });

  it("przeglądarka rozpoczynająca płatność dostaje ciasteczko sesji; limit liczy trwające płatności", async () => {
    cookieSets.length = 0;
    limitCalls.length = 0;
    await catchRedirect(startPaidCheckout("ev1", "konf", "tt1", { status: "idle" }, form()));
    const sessionId = (db.inserts("orders")[0] as { p24_session_id: string }).p24_session_id;
    expect(cookieSets).toContainEqual(
      expect.objectContaining({ name: "eventflow_checkout_session", value: sessionId }),
    );
    expect(limitCalls).toContainEqual({ includePendingOrders: true });
  });

  it("limit kodu uwzględnia trwające płatności z tym kodem", async () => {
    discountCode = { ...discountCode!, max_uses: 2, uses_count: 1 };
    db.results["orders:select"] = () => ({ data: null, error: null, count: 1 });
    const { result } = await catchRedirect(
      startPaidCheckout("ev1", "konf", "tt1", { status: "idle" }, form({ discount_code: "lato" })),
    );
    expect(result).toEqual({ status: "error", message: "Kod rabatowy wyczerpany." });
    expect(db.inserts("orders")).toHaveLength(0);
  });

  it("brak konfiguracji płatności nadal blokuje zakup z częściowym rabatem", async () => {
    p24.getPaymentConfig.mockResolvedValueOnce(null);
    const { result } = await catchRedirect(
      startPaidCheckout("ev1", "konf", "tt1", { status: "idle" }, form({ discount_code: "lato" })),
    );
    expect((result as { message: string }).message).toMatch(/nie są skonfigurowane/);
    expect(db.inserts("orders")).toHaveLength(0);
  });
});

describe("chwilowa awaria bazy — komunikat „spróbuj za chwilę”, nie „nie istnieje”", () => {
  let errorLog: ReturnType<typeof vi.spyOn>;
  beforeEach(() => {
    errorLog = vi.spyOn(console, "error").mockImplementation(() => {});
  });
  afterEach(() => {
    // W logach tylko kody błędów — bez adresu kupującego.
    expect(JSON.stringify(errorLog.mock.calls)).not.toContain("anna@example.com");
    errorLog.mockRestore();
  });

  it("bilet darmowy: błąd odczytu wydarzenia", async () => {
    db.results["events:select"] = () => ({ data: null, error: DB_TIMEOUT });
    const { url, result } = await catchRedirect(completeFreeCheckout("ev1", "konf", "tt1", { status: "idle" }, form()));
    expect(url).toBeUndefined();
    expect(result).toEqual(TRANSIENT);
    expect(db.inserts("attendees")).toHaveLength(0);
  });

  it("bilet darmowy: wydarzenie naprawdę nie istnieje (baza sprawna) — dotychczasowy komunikat", async () => {
    db.results["events:select"] = () => ({ data: null, error: null });
    const { result } = await catchRedirect(completeFreeCheckout("ev1", "konf", "tt1", { status: "idle" }, form()));
    expect(result).toEqual({ status: "error", message: "Wydarzenie nie istnieje." });
  });

  it("bilet darmowy: błąd odczytu typu biletu to nie „Typ biletu niedostępny”", async () => {
    db.results["ticket_types:select"] = () => ({ data: null, error: DB_TIMEOUT });
    const { result } = await catchRedirect(completeFreeCheckout("ev1", "konf", "tt1", { status: "idle" }, form()));
    expect(result).toEqual(TRANSIENT);
  });

  it("bilet darmowy: błąd rezerwacji puli to nie „Brak dostępnych miejsc”", async () => {
    db.rpcResults.try_reserve_ticket_quantity = () => ({ data: null, error: DB_TIMEOUT });
    const { result } = await catchRedirect(completeFreeCheckout("ev1", "konf", "tt1", { status: "idle" }, form()));
    expect(result).toEqual(TRANSIENT);
    expect(db.inserts("attendees")).toHaveLength(0);
  });

  it("bilet płatny: błąd odczytu wydarzenia", async () => {
    db.results["events:select"] = () => ({ data: null, error: DB_TIMEOUT });
    const { url, result } = await catchRedirect(startPaidCheckout("ev1", "konf", "tt1", { status: "idle" }, form()));
    expect(url).toBeUndefined();
    expect(result).toEqual(TRANSIENT);
    expect(p24.registerTransaction).not.toHaveBeenCalled();
  });

  it("bilet płatny: błąd odczytu kodu rabatowego to nie „Nieprawidłowy kod”", async () => {
    ticketType = { id: "tt1", price: 4999, quantity_total: 10, sales_start: null, sales_end: null };
    db.results["discount_codes:select"] = () => ({ data: null, error: DB_TIMEOUT });
    const { result } = await catchRedirect(
      startPaidCheckout("ev1", "konf", "tt1", { status: "idle" }, form({ discount_code: "lato" })),
    );
    expect(result).toEqual(TRANSIENT);
    expect(db.rpcCalls).toHaveLength(0);
  });

  it("rabat 100%: błąd użycia kodu to nie „Kod rabatowy wyczerpany”", async () => {
    ticketType = { id: "tt1", price: 4999, quantity_total: 10, sales_start: null, sales_end: null };
    discountCode = { id: "dc1", kind: "percent", value: 100, max_uses: null, uses_count: 0, ticket_type_id: null, valid_from: null, valid_until: null };
    db.rpcResults.try_use_discount_code = () => ({ data: null, error: DB_TIMEOUT });
    const { result } = await catchRedirect(
      startPaidCheckout("ev1", "konf", "tt1", { status: "idle" }, form({ discount_code: "prelegent" })),
    );
    expect(result).toEqual(TRANSIENT);
    expect(db.inserts("attendees")).toHaveLength(0);
  });

  it("rabat 100%: błąd rezerwacji puli — użycie kodu oddane, komunikat przejściowy", async () => {
    ticketType = { id: "tt1", price: 4999, quantity_total: 10, sales_start: null, sales_end: null };
    discountCode = { id: "dc1", kind: "percent", value: 100, max_uses: null, uses_count: 0, ticket_type_id: null, valid_from: null, valid_until: null };
    db.rpcResults.try_reserve_ticket_quantity = () => ({ data: null, error: DB_TIMEOUT });
    const { result } = await catchRedirect(
      startPaidCheckout("ev1", "konf", "tt1", { status: "idle" }, form({ discount_code: "prelegent" })),
    );
    expect(result).toEqual(TRANSIENT);
    expect(db.rpcCalls.map((c) => c.fn)).toEqual([
      "try_use_discount_code",
      "try_reserve_ticket_quantity",
      "release_discount_code_use",
    ]);
  });

  it("bilet płatny: błąd rezerwacji puli przed płatnością — bez zamówienia", async () => {
    ticketType = { id: "tt1", price: 4999, quantity_total: 10, sales_start: null, sales_end: null };
    db.rpcResults.try_reserve_ticket_quantity = () => ({ data: null, error: DB_TIMEOUT });
    const { result } = await catchRedirect(startPaidCheckout("ev1", "konf", "tt1", { status: "idle" }, form()));
    expect(result).toEqual(TRANSIENT);
    expect(db.inserts("orders")).toHaveLength(0);
    expect(p24.registerTransaction).not.toHaveBeenCalled();
  });
});

describe("limit prób rejestracji (e-mail i IP)", () => {
  let warnLog: ReturnType<typeof vi.spyOn>;
  beforeEach(() => {
    warnLog = vi.spyOn(console, "warn").mockImplementation(() => {});
  });
  afterEach(() => warnLog.mockRestore());

  it("bilet darmowy po przekroczeniu limitu: bez duplikatu, rezerwacji, zapisów, maila i cookie", async () => {
    rateLimitCheck.mockImplementation(async () => false);
    const { url, result } = await catchRedirect(completeFreeCheckout("ev1", "konf", "tt1", { status: "idle" }, form()));
    expect(url).toBeUndefined();
    expect(result).toEqual(RATE_LIMITED);
    expect(rateLimitCheck).toHaveBeenCalledTimes(1);
    expect(rateLimitCheck.mock.calls[0][0]).toMatchObject({ eventId: "ev1", email: "anna@example.com" });
    expect(duplicateChecks).not.toHaveBeenCalled();
    expect(db.rpcCalls).toHaveLength(0);
    expect(db.calls.filter((c) => c.op !== "select")).toHaveLength(0);
    expect(mail.confirmation).not.toHaveBeenCalled();
    expect(mail.pending).not.toHaveBeenCalled();
    expect(cookieSets).toHaveLength(0);
  });

  it("bilet płatny po przekroczeniu limitu: bez rezerwacji, zamówienia i Przelewy24", async () => {
    ticketType = { id: "tt1", price: 4999, quantity_total: 10, sales_start: null, sales_end: null };
    rateLimitCheck.mockImplementation(async () => false);
    const { url, result } = await catchRedirect(startPaidCheckout("ev1", "konf", "tt1", { status: "idle" }, form()));
    expect(url).toBeUndefined();
    expect(result).toEqual(RATE_LIMITED);
    expect(duplicateChecks).not.toHaveBeenCalled();
    expect(db.rpcCalls).toHaveLength(0);
    expect(db.inserts("orders")).toHaveLength(0);
    expect(p24.getPaymentConfig).not.toHaveBeenCalled();
    expect(p24.registerTransaction).not.toHaveBeenCalled();
    expect(cookieSets).toHaveLength(0);
  });

  it("rabat 100%: limiter wołany dokładnie raz; po przekroczeniu bez użycia kodu", async () => {
    ticketType = { id: "tt1", price: 4999, quantity_total: 10, sales_start: null, sales_end: null };
    discountCode = { id: "dc1", kind: "percent", value: 100, max_uses: 5, uses_count: 0, ticket_type_id: null, valid_from: null, valid_until: null };
    const { url } = await catchRedirect(
      startPaidCheckout("ev1", "konf", "tt1", { status: "idle" }, form({ discount_code: "prelegent" })),
    );
    expect(url).toContain("/checkout/success");
    expect(rateLimitCheck).toHaveBeenCalledTimes(1);

    db.reset();
    db.results["events:select"] = () => ({ data: event, error: null });
    db.results["ticket_types:select"] = () => ({ data: ticketType, error: null });
    db.results["discount_codes:select"] = () => ({ data: discountCode, error: null });
    rateLimitCheck.mockClear();
    rateLimitCheck.mockImplementation(async () => false);
    const { result } = await catchRedirect(
      startPaidCheckout("ev1", "konf", "tt1", { status: "idle" }, form({ discount_code: "prelegent" })),
    );
    expect(result).toEqual(RATE_LIMITED);
    expect(rateLimitCheck).toHaveBeenCalledTimes(1);
    expect(db.rpcCalls.map((c) => c.fn)).not.toContain("try_use_discount_code");
    expect(db.inserts("attendees")).toHaveLength(0);
  });

  it("ta sama odpowiedź dla adresu już zarejestrowanego (bez wyroczni)", async () => {
    duplicate.message = "Już zarejestrowany — link wysłany.";
    rateLimitCheck.mockImplementation(async () => false);
    const { result } = await catchRedirect(completeFreeCheckout("ev1", "konf", "tt1", { status: "idle" }, form()));
    expect(result).toEqual(RATE_LIMITED);
  });

  it("błędny formularz, za długie pola i nieistniejące wydarzenie nie zużywają limitu", async () => {
    const tooLong = "x".repeat(101);
    const cases = [
      form({ email: "zly-adres" }),
      form({ first_name: tooLong }),
      form({ last_name: tooLong }),
      form({ email: `${"a".repeat(250)}@example.com` }),
    ];
    for (const fd of cases) {
      const free = await catchRedirect(completeFreeCheckout("ev1", "konf", "tt1", { status: "idle" }, fd));
      const paid = await catchRedirect(startPaidCheckout("ev1", "konf", "tt1", { status: "idle" }, fd));
      expect((free.result as { status: string }).status).toBe("error");
      expect((paid.result as { status: string }).status).toBe("error");
    }
    db.results["events:select"] = () => ({ data: null, error: null });
    await catchRedirect(completeFreeCheckout("ev1", "konf", "tt1", { status: "idle" }, form()));
    await catchRedirect(startPaidCheckout("ev1", "konf", "tt1", { status: "idle" }, form()));
    expect(rateLimitCheck).not.toHaveBeenCalled();
    expect(db.calls.filter((c) => c.op !== "select")).toHaveLength(0);
  });

  it("za długie imię, nazwisko albo e-mail: komunikat jak w rejestracji", async () => {
    const { result } = await catchRedirect(
      completeFreeCheckout("ev1", "konf", "tt1", { status: "idle" }, form({ last_name: "x".repeat(101) })),
    );
    expect(result).toEqual({ status: "error", message: "Imię, nazwisko albo e-mail są za długie." });
    const paid = await catchRedirect(
      startPaidCheckout("ev1", "konf", "tt1", { status: "idle" }, form({ first_name: "x".repeat(101) })),
    );
    expect(paid.result).toEqual({ status: "error", message: "Imię, nazwisko albo e-mail są za długie." });
    expect(db.calls).toHaveLength(0);
  });

  it("brak funkcji limitu w bazie (migracja niewgrana): zakup przechodzi, w logu tylko kod", async () => {
    rateLimitCheck.mockImplementation((p) => registrationRateLimit.checkRegistrationRateLimit(p));
    db.rpcResults.try_consume_rate_limit = () => ({ data: null, error: { code: "PGRST202", message: "not found" } });
    const { url } = await catchRedirect(completeFreeCheckout("ev1", "konf", "tt1", { status: "idle" }, form()));
    expect(url).toContain("/checkout/success");
    expect(db.rpcCalls.map((c) => c.fn)).toEqual(["try_consume_rate_limit", "try_reserve_ticket_quantity"]);
    expect(db.inserts("attendees")).toHaveLength(1);
    expect(String(warnLog.mock.calls.flat().join(" "))).toContain("PGRST202");
    expect(JSON.stringify(warnLog.mock.calls)).not.toContain("anna@example.com");
  });

  it("prawdziwy limiter: wyczerpany klucz → komunikat, rpc limitu jedyne wywołanie", async () => {
    rateLimitCheck.mockImplementation((p) => registrationRateLimit.checkRegistrationRateLimit(p));
    db.rpcResults.try_consume_rate_limit = () => ({ data: 1, error: null });
    const { result } = await catchRedirect(completeFreeCheckout("ev1", "konf", "tt1", { status: "idle" }, form()));
    expect(result).toEqual(RATE_LIMITED);
    expect(db.rpcCalls.map((c) => c.fn)).toEqual(["try_consume_rate_limit"]);
    const args = db.rpcCalls[0].args as { p_scope: string; p_keys: string[]; p_window_seconds: number };
    expect(args.p_scope).toBe("registration");
    expect(args.p_window_seconds).toBe(600);
    expect(JSON.stringify(args)).not.toContain("anna@example.com");
  });
});

describe("prośba o fakturę w kasie", () => {
  const INVOICE_FIELDS = {
    invoice_requested: "on",
    invoice_type: "company",
    invoice_name: "Firma Testowa sp. z o.o.",
    invoice_nip: "PL 123-456-32-18",
    invoice_street: "ul. Prosta 1/2",
    invoice_postal_code: "00950",
    invoice_city: "Warszawa",
  };

  beforeEach(() => {
    ticketType = { id: "tt1", price: 4999, quantity_total: 10, sales_start: null, sales_end: null };
    discountCode = { id: "dc1", kind: "percent", value: 20, max_uses: 5, uses_count: 0, ticket_type_id: null, valid_from: null, valid_until: null };
    db.rpcResults.create_pending_order_with_discount = () => ({ data: "order-1", error: null });
  });

  it("bez kodu: dane do faktury zapisane w tym samym insercie zamówienia (wersja schematu, NIP bez separatorów)", async () => {
    const { url } = await catchRedirect(startPaidCheckout("ev1", "konf", "tt1", { status: "idle" }, form(INVOICE_FIELDS)));
    expect(url).toContain("/trnRequest/tok");
    const [order] = db.inserts("orders");
    expect(order.invoice_data).toEqual({
      v: 1,
      type: "company",
      name: "Firma Testowa sp. z o.o.",
      nip: "1234563218",
      street: "ul. Prosta 1/2",
      postal_code: "00-950",
      city: "Warszawa",
      country: "Polska",
      email: "anna@example.com",
      requested_at: expect.any(String),
    });
  });

  it("bez zaznaczenia „Chcę fakturę”: invoice_data null, pola faktury ignorowane", async () => {
    const rest: Record<string, string> = { ...INVOICE_FIELDS };
    delete rest.invoice_requested;
    await catchRedirect(startPaidCheckout("ev1", "konf", "tt1", { status: "idle" }, form(rest)));
    expect(db.inserts("orders")[0].invoice_data).toBeNull();
  });

  it("z kodem częściowym: funkcja SQL bez zmian, dane do faktury dopisane UPDATE-em przed płatnością", async () => {
    const { url } = await catchRedirect(
      startPaidCheckout("ev1", "konf", "tt1", { status: "idle" }, form({ ...INVOICE_FIELDS, discount_code: "lato", invoice_email: "faktury@firma.pl" })),
    );
    expect(url).toContain("/trnRequest/tok");
    const update = db.calls.find((c) => c.table === "orders" && c.op === "update" && (c.payload as Record<string, unknown>).invoice_data);
    expect(update?.filters).toContainEqual(["eq:id", "order-1"]);
    expect((update?.payload as { invoice_data: Record<string, unknown> }).invoice_data).toMatchObject({
      nip: "1234563218",
      email: "faktury@firma.pl",
    });
  });

  it("z kodem: nieudany zapis danych do faktury — zamówienie „failed”, miejsce oddane, bez płatności", async () => {
    db.results["orders:update"] = (c) => {
      const p = c.payload as Record<string, unknown>;
      if (p.invoice_data) return { data: null, error: DB_TIMEOUT };
      return { data: p.status === "failed" ? [{ id: "order-1" }] : null, error: null };
    };
    const errors = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      const { result } = await catchRedirect(
        startPaidCheckout("ev1", "konf", "tt1", { status: "idle" }, form({ ...INVOICE_FIELDS, discount_code: "lato" })),
      );
      expect(result).toEqual(TRANSIENT);
      expect(p24.registerTransaction).not.toHaveBeenCalled();
      expect(db.rpcCalls.map((c) => c.fn)).toContain("unreserve_ticket_quantity");
      expect(db.inserts("order_items")).toHaveLength(0);
      // W logu tylko kod błędu — bez NIP-u ani nazwy firmy.
      expect(JSON.stringify(errors.mock.calls)).not.toMatch(/1234563218|Firma Testowa/);
    } finally {
      errors.mockRestore();
    }
  });

  it.each([
    [{ invoice_nip: "1234563219" }, /Nieprawidłowy NIP/],
    [{ invoice_nip: "" }, /Podaj NIP/],
    [{ invoice_name: "" }, /nazwę firmy/],
    [{ invoice_postal_code: "0095" }, /00-000/],
    [{ invoice_name: "x".repeat(201) }, /za długa/],
    [{ invoice_email: "nie-mail" }, /e-mail do faktury/],
  ])("niepoprawne dane faktury (%o): komunikat, bez rezerwacji i zamówienia", async (override, message) => {
    const { result } = await catchRedirect(
      startPaidCheckout("ev1", "konf", "tt1", { status: "idle" }, form({ ...INVOICE_FIELDS, ...override })),
    );
    expect(result).toMatchObject({ status: "error", message: expect.stringMatching(message) });
    expect(db.rpcCalls).toHaveLength(0);
    expect(db.inserts("orders")).toHaveLength(0);
    expect(rateLimitCheck).not.toHaveBeenCalled();
  });

  it("osoba prywatna: bez NIP-u", async () => {
    await catchRedirect(
      startPaidCheckout(
        "ev1",
        "konf",
        "tt1",
        { status: "idle" },
        form({ ...INVOICE_FIELDS, invoice_type: "person", invoice_name: "Anna Kowalska", invoice_nip: "" }),
      ),
    );
    expect(db.inserts("orders")[0].invoice_data).toMatchObject({ type: "person", name: "Anna Kowalska", nip: null });
  });

  it("rabat 100% (zamówienie na 0 zł): bez faktury, nawet gdy zaznaczono", async () => {
    discountCode = { id: "dc1", kind: "percent", value: 100, max_uses: 5, uses_count: 0, ticket_type_id: null, valid_from: null, valid_until: null };
    const { url } = await catchRedirect(
      startPaidCheckout("ev1", "konf", "tt1", { status: "idle" }, form({ ...INVOICE_FIELDS, discount_code: "prelegent" })),
    );
    expect(url).toContain("/checkout/success");
    expect(db.inserts("orders")[0]).not.toHaveProperty("invoice_data");
    expect(db.calls.filter((c) => c.table === "orders" && c.op === "update")).toHaveLength(0);
  });

  it.each(["", "1234563219"])("rabat 100%, NIP „%s” (pusty albo zły): bilet wydany, walidacja faktury pominięta", async (nip) => {
    discountCode = { id: "dc1", kind: "percent", value: 100, max_uses: 5, uses_count: 0, ticket_type_id: null, valid_from: null, valid_until: null };
    const { url, result } = await catchRedirect(
      startPaidCheckout("ev1", "konf", "tt1", { status: "idle" }, form({ ...INVOICE_FIELDS, invoice_nip: nip, discount_code: "prelegent" })),
    );
    expect(result).toBeUndefined();
    expect(url).toContain("/checkout/success");
    expect(db.inserts("orders")[0]).not.toHaveProperty("invoice_data");
  });

  it("kod częściowy z błędnym NIP-em: komunikat faktury przed rezerwacją puli i zamówieniem", async () => {
    const { result } = await catchRedirect(
      startPaidCheckout("ev1", "konf", "tt1", { status: "idle" }, form({ ...INVOICE_FIELDS, invoice_nip: "1234563219", discount_code: "lato" })),
    );
    expect(result).toMatchObject({ status: "error", message: expect.stringMatching(/Nieprawidłowy NIP/) });
    expect(db.rpcCalls.map((c) => c.fn)).not.toContain("try_reserve_ticket_quantity");
    expect(db.rpcCalls.map((c) => c.fn)).not.toContain("create_pending_order_with_discount");
    expect(db.inserts("orders")).toHaveLength(0);
    expect(p24.registerTransaction).not.toHaveBeenCalled();
  });

  it("bilet darmowy: pola faktury ignorowane", async () => {
    ticketType = { id: "tt1", price: 0, quantity_total: 10, sales_start: null, sales_end: null };
    await catchRedirect(completeFreeCheckout("ev1", "konf", "tt1", { status: "idle" }, form(INVOICE_FIELDS)));
    expect(db.inserts("orders")[0]).not.toHaveProperty("invoice_data");
  });
});
