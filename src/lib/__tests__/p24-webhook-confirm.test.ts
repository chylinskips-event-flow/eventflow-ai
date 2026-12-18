import { beforeEach, describe, expect, it, vi } from "vitest";
import { createCheckoutDbMock } from "./helpers/checkout-db-mock";

// Webhook P24 po pozytywnej weryfikacji: potwierdzenie zamówienia przez confirm_paid_order (pula,
// licznik kodu), bilet z danymi z formularza, a przy braku miejsc — bez biletu i z powiadomieniem.

const db = createCheckoutDbMock();
const sent = { confirmation: [] as unknown[], invoice: [] as unknown[], overbooked: [] as { to: string; info: Record<string, unknown> }[] };
let order: Record<string, unknown>;
const verify = { result: { ok: true, data: { status: "success" } } as Record<string, unknown> };

vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => db.client }));
vi.mock("@/lib/p24", () => ({
  getPaymentConfig: async () => ({ crc: "crc" }),
  computeNotifySign: () => "sig",
  verifyTransaction: async () => verify.result,
}));
// Mail z biletem idzie przez kolejkę (wysyłka po odpowiedzi) — sprawdzamy zakolejkowane.
vi.mock("@/lib/email/outbox", () => ({
  queueAttendeeEmail: async (job: unknown) => void sent.confirmation.push(job),
  queueInvoiceRequestEmail: async (job: unknown) => void sent.invoice.push(job),
}));
vi.mock("@/lib/booth-requests", () => ({ getOrganizerEmail: async () => "org@example.com" }));
vi.mock("@/lib/email/order-overbooked", () => ({
  sendOrderOverbookedEmail: async (to: string, info: Record<string, unknown>) => void sent.overbooked.push({ to, info }),
}));

const webhook = await import("@/app/api/p24/webhook/route");

const notify = () =>
  webhook.POST(
    new Request("https://eventro.pl/api/p24/webhook", {
      method: "POST",
      body: JSON.stringify({ sessionId: "p24_s1", sign: "sig", amount: 4000, orderId: 77, merchantId: 1, posId: 1, originAmount: 4000, currency: "PLN", methodId: 1, statement: "x" }),
    }) as never,
  );

beforeEach(() => {
  db.reset();
  sent.confirmation = [];
  sent.invoice = [];
  sent.overbooked = [];
  verify.result = { ok: true, data: { status: "success" } };
  order = {
    id: "o1",
    event_id: "ev1",
    status: "pending",
    total_amount: 4000,
    currency: "PLN",
    buyer_name: "Anna Maria Kowalska-Nowak",
    buyer_first_name: "Anna Maria",
    buyer_last_name: "Kowalska-Nowak",
    buyer_email: "anna@example.com",
    marketing_consent: true,
    p24_session_id: "p24_s1",
    created_at: "2026-11-20T10:00:00.000Z",
  };
  db.results["orders:select"] = () => ({ data: order, error: null });
  db.results["events:select"] = () => ({ data: { id: "ev1", name: "Konf", slug: "konf", organization_id: "org1" }, error: null });
  db.results["order_items:select"] = () => ({ data: [{ ticket_type_id: "tt1", quantity: 1 }], error: null });
  db.rpcResults.confirm_paid_order = () => ({ data: "paid", error: null });
});

describe("webhook P24: potwierdzona płatność", () => {
  it("bilet z imieniem, nazwiskiem i zgodą marketingową z formularza", async () => {
    const res = await notify();
    expect(res.status).toBe(200);
    expect(db.rpcCalls).toEqual([{ fn: "confirm_paid_order", args: { p_order_id: "o1", p_p24_order_id: "77" } }]);
    const [attendee] = db.inserts("attendees");
    expect(attendee).toMatchObject({
      first_name: "Anna Maria",
      last_name: "Kowalska-Nowak",
      marketing_consent: true,
      gdpr_consent_at: "2026-11-20T10:00:00.000Z",
      status: "approved",
    });
    expect(db.inserts("tickets")).toHaveLength(1);
    // Zamówienie oznacza jako opłacone funkcja SQL, nie bezpośredni UPDATE.
    expect(db.calls.filter((c) => c.table === "orders" && c.op === "update")).toHaveLength(0);
    expect(sent.confirmation).toEqual([
      {
        kind: "attendee_confirmation",
        eventId: "ev1",
        attendeeId: "attendees-new",
        to: "anna@example.com",
        firstName: "Anna Maria",
        templateType: "registration_confirmed",
        origin: expect.any(String),
      },
    ]);
  });

  it("dane profilu z kasy (obowiązkowe pola) trafiają do uczestnika, obce klucze nie", async () => {
    order.buyer_profile = { company: " Firma SA ", job_title: "CEO", interests: ["AI", 5], goal: "", status: "pending" };
    await notify();
    const [attendee] = db.inserts("attendees") as Record<string, unknown>[];
    expect(attendee).toMatchObject({ company: "Firma SA", job_title: "CEO", interests: ["AI"], status: "approved" });
    expect(attendee).not.toHaveProperty("goal");
    expect(attendee).not.toHaveProperty("industry");
  });

  it("starsze zamówienie bez osobnych pól: imię to pierwszy wyraz, reszta to nazwisko", async () => {
    order.buyer_first_name = null;
    order.buyer_last_name = null;
    order.marketing_consent = false;
    await notify();
    expect(db.inserts("attendees")[0]).toMatchObject({
      first_name: "Anna",
      last_name: "Maria Kowalska-Nowak",
      marketing_consent: false,
    });
  });

  it("płatność po wygaśnięciu rezerwacji, pula wyczerpana: bez biletu, powiadomienie organizatora", async () => {
    db.rpcResults.confirm_paid_order = () => ({ data: "paid_overbooked", error: null });
    const res = await notify();
    expect(res.status).toBe(200);
    expect(db.inserts("attendees")).toHaveLength(0);
    expect(db.inserts("tickets")).toHaveLength(0);
    expect(sent.confirmation).toHaveLength(0);
    expect(sent.overbooked).toEqual([
      {
        to: "org@example.com",
        info: expect.objectContaining({ buyerEmail: "anna@example.com", amount: 4000, p24OrderId: "77", sessionId: "p24_s1" }),
      },
    ]);
  });

  it("kupujący już zarejestrowany przed potwierdzeniem: mark_order_overbooked, bez biletu, reason duplicate", async () => {
    db.results["attendees:select"] = () => ({ data: [{ status: "approved" }], error: null });
    db.rpcResults.mark_order_overbooked = () => ({ data: "paid_overbooked", error: null });
    const res = await notify();
    expect(res.status).toBe(200);
    // Bez confirm_paid_order: miejsce wraca do puli w SQL, licznik kodu rabatowego nie rośnie.
    expect(db.rpcCalls).toEqual([{ fn: "mark_order_overbooked", args: { p_order_id: "o1", p_p24_order_id: "77" } }]);
    expect(db.inserts("attendees")).toHaveLength(0);
    expect(db.inserts("tickets")).toHaveLength(0);
    expect(sent.confirmation).toHaveLength(0);
    expect(sent.overbooked).toEqual([{ to: "org@example.com", info: expect.objectContaining({ reason: "duplicate", p24OrderId: "77" }) }]);
  });

  it("adres zarejestrowany w trakcie (konflikt indeksu): status i miejsce atomowo w SQL, kod oddany, reason duplicate", async () => {
    order.discount_code_id = "dc1";
    db.rpcResults.mark_paid_order_overbooked = () => ({ data: 1, error: null });
    db.results["attendees:insert"] = () => ({
      data: null,
      error: {
        code: "23505",
        message: 'duplicate key value violates unique constraint "attendees_event_email_active_key"',
        details: "Key (event_id, lower(btrim(email)))=(ev1, anna@example.com) already exists.",
      },
    });
    const errors = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      const res = await notify();
      expect(res.status).toBe(200);
      expect(await res.json()).toEqual({ responseCode: 0 });
      expect(db.rpcCalls).toEqual([
        { fn: "confirm_paid_order", args: { p_order_id: "o1", p_p24_order_id: "77" } },
        { fn: "mark_paid_order_overbooked", args: { p_order_id: "o1" } },
        { fn: "release_discount_code_use", args: { p_code_id: "dc1" } },
      ]);
      // Zamówienie bez biletu nie zostaje 'paid' (liczyłoby się jako sprzedane, strona powrotu obiecywałaby
      // bilet). Status i miejsce zmienia jedna funkcja SQL — bez zwolnienia miejsca przed zmianą statusu.
      expect(db.calls.filter((c) => c.table === "orders" && c.op === "update")).toHaveLength(0);
      expect(db.inserts("tickets")).toHaveLength(0);
      expect(sent.confirmation).toHaveLength(0);
      expect(sent.overbooked).toEqual([
        {
          to: "org@example.com",
          info: expect.objectContaining({ reason: "duplicate", buyerEmail: "anna@example.com", p24OrderId: "77" }),
        },
      ]);
      // Logi bez adresu e-mail (error.details go zawiera).
      const logged = JSON.stringify(errors.mock.calls);
      expect(logged).not.toContain("anna@example.com");
      expect(logged).toContain("o1");
    } finally {
      errors.mockRestore();
    }
  });

  it("konflikt adresu, SQL bez zmiany statusu (-1, np. równoległe rozliczenie): bez zwrotu kodu", async () => {
    order.discount_code_id = "dc1";
    db.rpcResults.mark_paid_order_overbooked = () => ({ data: -1, error: null });
    db.results["attendees:insert"] = () => ({ data: null, error: { code: "23505", message: "attendees_event_email_active_key" } });
    const errors = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      await notify();
      expect(db.rpcCalls.map((c) => c.fn)).toEqual(["confirm_paid_order", "mark_paid_order_overbooked"]);
    } finally {
      errors.mockRestore();
    }
  });

  it("konflikt adresu, błąd SQL: zamówienie zostaje paid, miejsce NIE zwolnione, w logu sam kod", async () => {
    db.rpcResults.mark_paid_order_overbooked = () => ({ data: null, error: { code: "57014", message: "anna@example.com" } });
    db.results["attendees:insert"] = () => ({ data: null, error: { code: "23505", message: "attendees_event_email_active_key" } });
    const errors = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      const res = await notify();
      expect(res.status).toBe(200);
      expect(db.rpcCalls.map((c) => c.fn)).toEqual(["confirm_paid_order", "mark_paid_order_overbooked"]);
      expect(db.calls.filter((c) => c.table === "orders" && c.op === "update")).toHaveLength(0);
      const logged = JSON.stringify(errors.mock.calls);
      expect(logged).toContain("57014");
      expect(logged).not.toContain("anna@example.com");
    } finally {
      errors.mockRestore();
    }
  });

  describe("konflikt adresu przed migracją (brak mark_paid_order_overbooked)", () => {
    beforeEach(() => {
      order.discount_code_id = "dc1";
      db.rpcResults.mark_paid_order_overbooked = () => ({ data: null, error: { code: "PGRST202", message: "missing" } });
      db.results["order_items:select"] = () => ({ data: [{ ticket_type_id: "tt1", quantity: 2 }], error: null });
      db.results["attendees:insert"] = () => ({ data: null, error: { code: "23505", message: "attendees_event_email_active_key" } });
    });

    it("najpierw status (warunek paid), potem miejsca (zsumowane po typie) i kod", async () => {
      db.results["orders:update"] = () => ({ data: [{ id: "o1" }], error: null });
      const errors = vi.spyOn(console, "error").mockImplementation(() => {});
      try {
        await notify();
        expect(db.rpcCalls).toEqual([
          { fn: "confirm_paid_order", args: { p_order_id: "o1", p_p24_order_id: "77" } },
          { fn: "mark_paid_order_overbooked", args: { p_order_id: "o1" } },
          { fn: "unreserve_ticket_quantity", args: { p_ticket_type_id: "tt1", p_quantity: 2 } },
          { fn: "release_discount_code_use", args: { p_code_id: "dc1" } },
        ]);
        const update = db.calls.find((c) => c.table === "orders" && c.op === "update");
        expect(update?.payload).toEqual({ status: "paid_overbooked" });
        expect(update?.filters).toEqual(expect.arrayContaining([["eq:id", "o1"], ["eq:status", "paid"]]));
      } finally {
        errors.mockRestore();
      }
    });

    it("nieudana zmiana statusu: bez zwolnienia miejsca i bez zwrotu kodu (log z kodem)", async () => {
      db.results["orders:update"] = () => ({ data: null, error: { code: "08006", message: "conn" } });
      const errors = vi.spyOn(console, "error").mockImplementation(() => {});
      try {
        await notify();
        expect(db.rpcCalls.map((c) => c.fn)).toEqual(["confirm_paid_order", "mark_paid_order_overbooked"]);
        expect(JSON.stringify(errors.mock.calls)).toContain("08006");
      } finally {
        errors.mockRestore();
      }
    });

    it("zamówienie już nie jest paid (0 wierszy): bez zwolnienia miejsca i bez zwrotu kodu", async () => {
      db.results["orders:update"] = () => ({ data: [], error: null });
      const errors = vi.spyOn(console, "error").mockImplementation(() => {});
      try {
        await notify();
        expect(db.rpcCalls.map((c) => c.fn)).toEqual(["confirm_paid_order", "mark_paid_order_overbooked"]);
      } finally {
        errors.mockRestore();
      }
    });
  });

  it("część biletów powstała, reszta w konflikcie: zamówienie zostaje paid, miejsca nie są zwalniane", async () => {
    db.results["order_items:select"] = () => ({ data: [{ ticket_type_id: "tt1", quantity: 2 }], error: null });
    let n = 0;
    db.results["attendees:insert"] = () =>
      ++n === 1
        ? { data: { id: "a1", qr_code_token: "q", check_in_token: "c" }, error: null }
        : { data: null, error: { code: "23505", message: "attendees_event_email_active_key" } };
    const errors = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      await notify();
      expect(db.rpcCalls.map((c) => c.fn)).toEqual(["confirm_paid_order"]);
      expect(db.inserts("tickets")).toHaveLength(1);
      expect(sent.overbooked).toHaveLength(1);
    } finally {
      errors.mockRestore();
    }
  });

  it("inny błąd zapisu uczestnika: zalogowany sam kod, bez zwalniania miejsca i bez powiadomienia", async () => {
    db.results["attendees:insert"] = () => ({
      data: null,
      error: { code: "23502", message: "null value", details: "Failing row contains (anna@example.com)" },
    });
    const errors = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      const res = await notify();
      expect(res.status).toBe(200);
      expect(db.rpcCalls.map((c) => c.fn)).toEqual(["confirm_paid_order"]);
      expect(db.inserts("tickets")).toHaveLength(0);
      expect(sent.overbooked).toHaveLength(0);
      const logged = JSON.stringify(errors.mock.calls);
      expect(logged).toContain("23502");
      expect(logged).not.toContain("anna@example.com");
    } finally {
      errors.mockRestore();
    }
  });

  it("zamówienie anulowane po upływie rezerwacji nie jest pomijane: idzie do potwierdzenia", async () => {
    order.status = "cancelled";
    await notify();
    expect(db.rpcCalls.map((c) => c.fn)).toEqual(["confirm_paid_order"]);
    expect(db.inserts("tickets")).toHaveLength(1);
  });

  it("zamówienie już opłacone: bez ponownego wystawienia", async () => {
    order.status = "paid";
    const res = await notify();
    expect(res.status).toBe(200);
    expect(db.rpcCalls).toHaveLength(0);
    expect(db.inserts("attendees")).toHaveLength(0);
  });

  it("równoległe powiadomienie już rozliczyło zamówienie (noop): bez biletu", async () => {
    db.rpcResults.confirm_paid_order = () => ({ data: "noop", error: null });
    await notify();
    expect(db.inserts("attendees")).toHaveLength(0);
  });

  it("błąd zapisu potwierdzenia: 500, żeby P24 ponowiło", async () => {
    db.rpcResults.confirm_paid_order = () => ({ data: null, error: { message: "boom" } });
    const res = await notify();
    expect(res.status).toBe(500);
    expect(db.inserts("attendees")).toHaveLength(0);
  });
});

describe("webhook P24: płatność nieudana", () => {
  beforeEach(() => {
    verify.result = { ok: true, data: { status: "failed" } };
  });

  it("anulowanie i zwolnienie miejsc jednym wywołaniem SQL (bez okna dla nocnej korekty)", async () => {
    db.rpcResults.cancel_pending_order_release = () => ({ data: 1, error: null });
    const res = await notify();
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ responseCode: 0 });
    expect(db.rpcCalls).toEqual([{ fn: "cancel_pending_order_release", args: { p_order_id: "o1", p_p24_order_id: "77" } }]);
    expect(db.calls.filter((c) => c.op === "update")).toHaveLength(0);
    expect(db.inserts("attendees")).toHaveLength(0);
  });

  it("zamówienie już nie oczekuje (-1): nic więcej", async () => {
    db.rpcResults.cancel_pending_order_release = () => ({ data: -1, error: null });
    await notify();
    expect(db.rpcCalls.map((c) => c.fn)).toEqual(["cancel_pending_order_release"]);
    expect(db.calls.filter((c) => c.op === "update")).toHaveLength(0);
  });

  it("błąd SQL: bez częściowych zmian, odpowiedź 0 jak dotąd, w logu sam kod", async () => {
    db.rpcResults.cancel_pending_order_release = () => ({ data: null, error: { code: "57014", message: "x" } });
    const errors = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      const res = await notify();
      expect(await res.json()).toEqual({ responseCode: 0 });
      expect(db.rpcCalls.map((c) => c.fn)).toEqual(["cancel_pending_order_release"]);
      expect(db.calls.filter((c) => c.op === "update")).toHaveLength(0);
      expect(JSON.stringify(errors.mock.calls)).toContain("57014");
    } finally {
      errors.mockRestore();
    }
  });

  it.each(["42883", "PGRST202"])("przed migracją (%s): dotychczasowa ścieżka — anulowanie, potem zwolnienie pozycji", async (code) => {
    db.rpcResults.cancel_pending_order_release = () => ({ data: null, error: { code, message: "missing" } });
    db.results["orders:update"] = () => ({ data: { id: "o1" }, error: null });
    db.results["order_items:select"] = () => ({
      data: [
        { ticket_type_id: "tt1", quantity: 2 },
        { ticket_type_id: "tt2", quantity: 1 },
      ],
      error: null,
    });
    await notify();
    const update = db.calls.find((c) => c.table === "orders" && c.op === "update");
    expect(update?.payload).toEqual({ status: "cancelled", p24_order_id: "77" });
    expect(update?.filters).toEqual(expect.arrayContaining([["eq:id", "o1"], ["eq:status", "pending"]]));
    expect(db.rpcCalls).toEqual([
      { fn: "cancel_pending_order_release", args: { p_order_id: "o1", p_p24_order_id: "77" } },
      { fn: "unreserve_ticket_quantity", args: { p_ticket_type_id: "tt1", p_quantity: 2 } },
      { fn: "unreserve_ticket_quantity", args: { p_ticket_type_id: "tt2", p_quantity: 1 } },
    ]);
  });
});

describe("webhook P24: prośba o fakturę", () => {
  const INVOICE = {
    v: 1,
    type: "company",
    name: "Firma SA",
    nip: "1234563218",
    street: "Prosta 1",
    postal_code: "00-950",
    city: "Warszawa",
    country: "Polska",
    email: "faktury@firma.pl",
    requested_at: "2026-11-20T10:00:00.000Z",
  };

  it("opłacone zamówienie z danymi do faktury: mail do organizatora zakolejkowany raz", async () => {
    order.invoice_data = INVOICE;
    const res = await notify();
    expect(res.status).toBe(200);
    expect(sent.invoice).toEqual([{ eventId: "ev1", orderId: "o1", origin: expect.any(String) }]);
    // Bilet i mail do kupującego jak zawsze.
    expect(sent.confirmation).toHaveLength(1);
  });

  it("ponowione powiadomienie (zamówienie już opłacone): bez drugiego maila o fakturze", async () => {
    order.invoice_data = INVOICE;
    await notify();
    order.status = "paid";
    await notify();
    expect(sent.invoice).toHaveLength(1);
  });

  it("równoległy webhook rozliczył zamówienie (noop): bez maila o fakturze", async () => {
    order.invoice_data = INVOICE;
    db.rpcResults.confirm_paid_order = () => ({ data: "noop", error: null });
    await notify();
    expect(sent.invoice).toHaveLength(0);
  });

  it("płatność bez miejsca (paid_overbooked): organizator i tak dostaje prośbę o fakturę (pieniądze wpłynęły)", async () => {
    order.invoice_data = INVOICE;
    db.rpcResults.confirm_paid_order = () => ({ data: "paid_overbooked", error: null });
    await notify();
    expect(sent.invoice).toHaveLength(1);
    expect(sent.overbooked).toHaveLength(1);
  });

  it("bez prośby o fakturę albo z uszkodzonymi danymi: bez maila", async () => {
    await notify();
    order.status = "pending";
    order.invoice_data = { v: 99, name: "x" };
    await notify();
    expect(sent.invoice).toHaveLength(0);
  });

  it("nieudana płatność: bez maila o fakturze", async () => {
    order.invoice_data = INVOICE;
    verify.result = { ok: true, data: { status: "failed" } };
    await notify();
    expect(sent.invoice).toHaveLength(0);
  });
});
