import { beforeEach, describe, expect, it, vi } from "vitest";

// Mail do organizatora o prośbie o fakturę: treść (dane nabywcy, kwota, numery, link do panelu,
// escapowanie) i wysyłka z kolejki — odczyt zamówienia w chwili wysyłki, adres organizatora.

type Result = { data: unknown; error: { code?: string } | null };
const db = {
  order: null as Record<string, unknown> | null,
  orderError: null as { code: string } | null,
  event: { id: "ev1", name: "Konf <b>", logo_url: null, timezone: "Europe/Warsaw", organization_id: "org1" } as Record<string, unknown> | null,
  types: [{ id: "tt1", name: "Normalny" }] as Record<string, unknown>[],
};

function from(table: string) {
  const run = async (): Promise<Result> => {
    if (table === "orders") return { data: db.orderError ? null : db.order, error: db.orderError };
    if (table === "events") return { data: db.event, error: null };
    if (table === "ticket_types") return { data: db.types, error: null };
    return { data: null, error: null };
  };
  const b: Record<string, unknown> = {
    select: () => b,
    eq: () => b,
    in: () => b,
    maybeSingle: run,
    then: (resolve: (r: Result) => unknown, reject?: (e: unknown) => unknown) => run().then(resolve, reject),
  };
  return b;
}

vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => ({ from }) }));
const organizer = { email: "org@example.com" as string | null };
vi.mock("@/lib/booth-requests", () => ({ getOrganizerEmail: async () => organizer.email }));
const sent: { params: { to: string; subject: string; html: string; eventId?: string | null }; opts: unknown }[] = [];
vi.mock("@/lib/email/send", () => ({
  sendAppEmail: async (params: { to: string; subject: string; html: string }, opts: unknown) => void sent.push({ params, opts }),
}));
vi.mock("@/lib/email/logo", () => ({ loadEmailLogo: async () => null, logoAttachments: () => [] }));

const { buildInvoiceRequestEmail, deliverInvoiceRequestEmail, invoicePanelFilter } = await import("@/lib/email/invoice-request");

const INVOICE = {
  v: 1,
  type: "company",
  name: "Firma <script>alert(1)</script> SA",
  nip: "1234563218",
  street: "Prosta 1",
  postal_code: "00-950",
  city: "Warszawa",
  country: "Polska",
  email: "faktury@firma.pl",
  requested_at: "2026-12-18T10:00:00.000Z",
};

beforeEach(() => {
  sent.length = 0;
  organizer.email = "org@example.com";
  db.orderError = null;
  db.order = {
    id: "o1",
    event_id: "ev1",
    status: "paid",
    total_amount: 12300,
    currency: "PLN",
    paid_at: "2026-12-18T10:05:00.000Z",
    p24_session_id: "p24_abc",
    p24_order_id: "77",
    invoice_data: INVOICE,
    order_items: [{ ticket_type_id: "tt1", quantity: 1 }],
  };
});

describe("treść maila o prośbie o fakturę", () => {
  it("dane nabywcy (escapowane), NIP, kwota brutto, numery, link do panelu", () => {
    const { subject, html } = buildInvoiceRequestEmail({
      eventName: "Konf",
      invoice: INVOICE as never,
      ticketNames: ["Normalny"],
      amount: 12300,
      currency: "PLN",
      paidAt: "18 grudnia 2026, 11:05",
      sessionId: "p24_abc",
      p24OrderId: "77",
      status: "paid",
      panelUrl: "https://eventro.pl/admin/events/ev1/tickets?tab=zamowienia&filtr=faktury",
    });
    expect(subject).toBe("Prośba o fakturę: Konf");
    expect(html).not.toContain("<script>");
    expect(html).toContain("&lt;script&gt;");
    expect(html).toContain("123-456-32-18");
    expect(html).toContain("123,00 PLN");
    expect(html).toContain("p24_abc");
    expect(html).toContain("77");
    expect(html).toContain("faktury@firma.pl");
    expect(html).toContain("Eventro nie wystawia faktur");
    expect(html).toContain("/admin/events/ev1/tickets?tab=zamowienia&filtr=faktury");
  });

  it("płatność bez biletu i zwrot: wyraźne ostrzeżenie", () => {
    const base = {
      eventName: "Konf",
      invoice: INVOICE as never,
      ticketNames: [],
      amount: 100,
      currency: "PLN",
      paidAt: null,
      sessionId: "s",
      p24OrderId: null,
      panelUrl: "https://x",
    };
    expect(buildInvoiceRequestEmail({ ...base, status: "paid_overbooked" }).html).toContain("bilet nie został wystawiony");
    expect(buildInvoiceRequestEmail({ ...base, status: "refunded" }).html).toContain("wystaw korektę");
  });
});

describe("wysyłka z kolejki", () => {
  const job = { orderId: "o1", eventId: "ev1", origin: "https://eventro.pl" };

  it("do organizatora, z kluczem idempotencji, nazwą biletu i datą płatności w strefie wydarzenia", async () => {
    expect(await deliverInvoiceRequestEmail(job, "outbox/x")).toEqual({ status: "sent" });
    expect(sent).toHaveLength(1);
    expect(sent[0].params.to).toBe("org@example.com");
    expect(sent[0].params.eventId).toBe("ev1");
    expect(sent[0].opts).toEqual({ idempotencyKey: "outbox/x" });
    expect(sent[0].params.html).toContain("Normalny");
    expect(sent[0].params.html).toContain("11:05");
    expect(sent[0].params.subject).toBe("Prośba o fakturę: Konf <b>");
  });

  it.each([
    ["zamówienie usunięte", () => (db.order = null), "order_deleted"],
    ["zamówienie innego wydarzenia", () => (db.order!.event_id = "ev2"), "event_mismatch"],
    ["zamówienie nieopłacone", () => (db.order!.status = "cancelled"), "status_changed"],
    ["brak danych do faktury", () => (db.order!.invoice_data = null), "no_invoice_data"],
    ["brak adresu organizatora", () => (organizer.email = null), "no_organizer_email"],
  ])("%s: anulowane bez wysyłki", async (_label, setup, reason) => {
    setup();
    expect(await deliverInvoiceRequestEmail(job)).toEqual({ status: "cancelled", reason });
    expect(sent).toHaveLength(0);
  });

  it.each([
    ["paid", "filtr=faktury", true],
    ["paid_overbooked", "filtr=paid", false],
    ["refunded", "filtr=refunded", false],
  ])("status %s: link do filtra, w którym zamówienie jest (%s)", async (status, filter, mentionsList) => {
    db.order!.status = status;
    expect(await deliverInvoiceRequestEmail(job)).toEqual({ status: "sent" });
    expect(sent[0].params.html).toMatch(new RegExp(`/admin/events/ev1/tickets\\?tab=zamowienia&(amp;)?${filter}"`));
    expect(sent[0].params.html.includes("Do zafakturowania")).toBe(mentionsList);
    expect(invoicePanelFilter(status)).toBe(filter.slice("filtr=".length));
  });

  it("błąd odczytu zamówienia: wyjątek przejściowy (ponowienie w kolejce)", async () => {
    db.orderError = { code: "57014" };
    await expect(deliverInvoiceRequestEmail(job)).rejects.toMatchObject({ name: "TransientDbError", code: "57014" });
  });
});
