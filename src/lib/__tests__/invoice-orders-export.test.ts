import { beforeEach, describe, expect, it, vi } from "vitest";
import { createCheckoutDbMock, type TableCall } from "./helpers/checkout-db-mock";
import type { OrderWithItems } from "@/lib/tickets";

// Prośby o fakturę u organizatora: eksport CSV i panel pokazują dane nabywcy tylko dla zamówień
// opłaconych (kasa zapisuje invoice_data już przy zamówieniu oczekującym), a filtr
// „Do zafakturowania” nie gubi starszych zamówień spoza limitu listy.

const db = createCheckoutDbMock();
const ownEvent = { value: { id: "ev1", slug: "konf", timezone: "Europe/Warsaw" } as Record<string, unknown> | null };
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => db.client }));
vi.mock("@/lib/events", () => ({ getOwnEvent: async () => ownEvent.value }));

const { GET } = await import("@/app/(organizer)/admin/events/[eventId]/tickets/faktury.csv/route");
const { getEventInvoiceOrders } = await import("@/lib/invoice-requests");
const { invoiceView, mergeInvoiceOrders } = await import("@/app/(organizer)/admin/events/[eventId]/tickets/invoice-view");

const INVOICE = {
  v: 1,
  type: "company",
  name: "Firma Testowa sp. z o.o.",
  nip: "1234563218",
  street: "ul. Prosta 1/2",
  postal_code: "00-950",
  city: "Warszawa",
  country: "Polska",
  email: "faktury@firma.pl",
  requested_at: "2026-12-18T10:00:00.000Z",
};

function order(id: string, status: string, extra: Partial<Record<string, unknown>> = {}) {
  return {
    id,
    event_id: "ev1",
    status,
    total_amount: 4999,
    currency: "PLN",
    buyer_email: `${id}@example.com`,
    p24_session_id: `p24_${id}`,
    p24_order_id: null,
    invoice_data: INVOICE,
    invoice_issued_at: null,
    paid_at: status === "pending" || status === "failed" || status === "cancelled" ? null : "2026-12-18T10:05:00.000Z",
    created_at: `2026-12-${id.padStart(2, "0")}T10:00:00.000Z`,
    order_items: [{ ticket_type_id: "tt1", quantity: 1, unit_price: 4999, line_total: 4999 }],
    ...extra,
  };
}

const ROWS = [
  order("1", "paid"),
  order("2", "pending"),
  order("3", "cancelled"),
  order("4", "failed"),
  order("5", "refunded"),
  order("6", "paid_overbooked"),
  order("7", "paid", { invoice_data: null }),
];

/** Atrapa bazy stosująca filtry zapytania (eq / not is null / in / gt) do wierszy. */
function applyFilters(c: TableCall) {
  return ROWS.filter((r) =>
    c.filters.every(([k, v]) => {
      const row = r as Record<string, unknown>;
      if (k.startsWith("eq:")) return row[k.slice(3)] === v;
      if (k.startsWith("in:")) return (v as unknown[]).includes(row[k.slice(3)]);
      if (k.startsWith("gt:")) return String(row[k.slice(3)]) > String(v);
      if (k === "not:invoice_data:is") return row.invoice_data !== null;
      return true;
    }),
  );
}

beforeEach(() => {
  db.reset();
  ownEvent.value = { id: "ev1", slug: "konf", timezone: "Europe/Warsaw" };
  db.results["orders:select"] = (c) => ({ data: applyFilters(c), error: null });
  db.results["ticket_types:select"] = () => ({ data: [{ id: "tt1", name: "Normalny" }], error: null });
});

describe("eksport CSV faktur", () => {
  it("tylko opłacone, bez biletu i zwrócone — porzucone, nieudane i oczekujące pominięte", async () => {
    const res = await GET(new Request("http://x"), { params: Promise.resolve({ eventId: "ev1" }) });
    expect(res.status).toBe(200);
    const orderCalls = db.calls.filter((c) => c.table === "orders");
    expect(orderCalls[0].filters).toContainEqual(["in:status", ["paid", "paid_overbooked", "refunded"]]);
    const lines = (await res.text()).replace(/^\uFEFF/, "").split("\r\n").filter(Boolean);
    expect(lines).toHaveLength(1 + 3);
    const body = lines.slice(1).join("\n");
    expect(body).toContain("p24_1");
    expect(body).toContain("p24_5");
    expect(body).toContain("p24_6");
    for (const id of ["2", "3", "4", "7"]) expect(body).not.toContain(`p24_${id}`);
    expect(body).not.toMatch(/anulowane|nieudane|czeka na płatność/);
  });

  it("bez dostępu do wydarzenia: 404 bez zapytań o zamówienia", async () => {
    ownEvent.value = null;
    const res = await GET(new Request("http://x"), { params: Promise.resolve({ eventId: "ev1" }) });
    expect(res.status).toBe(404);
    expect(db.calls.filter((c) => c.table === "orders")).toHaveLength(0);
  });
});

describe("panel: zamówienia z prośbą o fakturę", () => {
  it("komplet opłaconych z prośbą o fakturę (keyset), bez nieopłaconych", async () => {
    const { orders, complete } = await getEventInvoiceOrders("ev1");
    expect(complete).toBe(true);
    expect(orders.map((o) => o.id).sort()).toEqual(["1", "5", "6"]);
    const [call] = db.calls.filter((c) => c.table === "orders");
    expect(call.filters).toEqual(
      expect.arrayContaining([
        ["eq:event_id", "ev1"],
        ["not:invoice_data:is", null],
        ["in:status", ["paid", "paid_overbooked", "refunded"]],
      ]),
    );
  });

  it("błąd bazy: complete false, w logu tylko kod", async () => {
    const errors = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      db.results["orders:select"] = () => ({ data: null, error: { code: "57014", message: "Firma Testowa timeout" } });
      expect(await getEventInvoiceOrders("ev1")).toEqual({ orders: [], complete: false });
      expect(JSON.stringify(errors.mock.calls)).toContain("57014");
      expect(JSON.stringify(errors.mock.calls)).not.toContain("Firma Testowa");
    } finally {
      errors.mockRestore();
    }
  });

  it("starsze zamówienia z fakturą dołączone do listy najnowszych, bez dubli, najnowsze na górze", () => {
    const list = [order("9", "pending"), order("8", "paid")] as unknown as OrderWithItems[];
    const invoices = [order("8", "paid"), order("1", "paid"), order("5", "refunded")] as unknown as OrderWithItems[];
    expect(mergeInvoiceOrders(list, invoices).map((o) => o.id)).toEqual(["9", "8", "5", "1"]);
    expect(mergeInvoiceOrders(list, [])).toBe(list);
  });

  it("dane nabywcy (NIP, adres) tylko przy opłaconych zamówieniach", () => {
    const fmt = new Intl.DateTimeFormat("pl-PL", { timeZone: "Europe/Warsaw" });
    for (const st of ["paid", "paid_overbooked", "refunded"]) {
      expect(invoiceView(order("1", st) as unknown as OrderWithItems, fmt)).toMatchObject({ nip: "123-456-32-18", name: INVOICE.name });
    }
    for (const st of ["pending", "cancelled", "failed"]) {
      expect(invoiceView(order("1", st) as unknown as OrderWithItems, fmt)).toBeNull();
    }
    expect(invoiceView(order("1", "paid", { total_amount: 0 }) as unknown as OrderWithItems, fmt)).toBeNull();
  });
});
