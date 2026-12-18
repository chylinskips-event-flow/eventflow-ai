import { beforeEach, describe, expect, it, vi } from "vitest";
import { createCheckoutDbMock } from "./helpers/checkout-db-mock";

// Panel zamówień: oznaczenie „Faktura wystawiona” — uprawnienia jak pozostałe akcje zamówień
// (getOwnEvent: organizator albo właściciel; recepcja i obcy nie), tylko zamówienia z prośbą
// o fakturę i wpłatą, zapis daty i osoby, bez nadpisywania pierwszego oznaczenia.

const db = createCheckoutDbMock();
const ownEvent = { value: { id: "ev1", organization_id: "org1" } as Record<string, unknown> | null };
const getOwnEvent = vi.fn(async (_eventId: string, _minRole?: string) => ownEvent.value);
const user = { value: { id: "user-1", email: "org@example.com" } as { id: string; email: string } | null };
const revalidated: string[] = [];

vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => db.client }));
vi.mock("@/lib/events", () => ({ getOwnEvent: (id: string, role?: string) => getOwnEvent(id, role) }));
vi.mock("@/lib/auth-user", () => ({ getCurrentAuthUser: async () => user.value }));
vi.mock("next/cache", () => ({ revalidatePath: (p: string) => void revalidated.push(p) }));

const { setInvoiceIssued } = await import("@/app/(organizer)/admin/events/[eventId]/tickets/invoice-actions");

const ORDER_ID = "11111111-1111-4111-8111-111111111111";
const updates = () => db.calls.filter((c) => c.table === "orders" && c.op === "update");

beforeEach(() => {
  db.reset();
  getOwnEvent.mockClear();
  ownEvent.value = { id: "ev1", organization_id: "org1" };
  user.value = { id: "user-1", email: "org@example.com" };
  revalidated.length = 0;
  db.results["orders:update"] = () => ({ data: [{ id: ORDER_ID, invoice_issued_at: "x" }], error: null });
});

describe("setInvoiceIssued", () => {
  it("oznaczenie: data i osoba, tylko zamówienie tego wydarzenia z prośbą o fakturę i wpłatą, bez nadpisywania", async () => {
    const result = await setInvoiceIssued("ev1", ORDER_ID, true);
    expect(result).toEqual({ ok: true, issuedAt: expect.any(String) });
    // Rola minimalna domyślna (organizator) — recepcja nie ma dostępu.
    expect(getOwnEvent).toHaveBeenCalledWith("ev1", undefined);
    const [u] = updates();
    expect(u.payload).toEqual({ invoice_issued_at: expect.any(String), invoice_issued_by: "user-1" });
    expect(u.filters).toEqual(
      expect.arrayContaining([
        ["eq:id", ORDER_ID],
        ["eq:event_id", "ev1"],
        ["not:invoice_data:is", null],
        ["in:status", ["paid", "paid_overbooked", "refunded"]],
        ["is:invoice_issued_at", null],
      ]),
    );
    expect(revalidated).toEqual(["/admin/events/ev1/tickets"]);
  });

  it("cofnięcie: czyści datę i osobę", async () => {
    db.results["orders:update"] = () => ({ data: [{ id: ORDER_ID, invoice_issued_at: null }], error: null });
    expect(await setInvoiceIssued("ev1", ORDER_ID, false)).toEqual({ ok: true, issuedAt: null });
    const [u] = updates();
    expect(u.payload).toEqual({ invoice_issued_at: null, invoice_issued_by: null });
    expect(u.filters).not.toContainEqual(["is:invoice_issued_at", null]);
  });

  it("brak dostępu do wydarzenia (recepcja, inna organizacja, wylogowany): bez zapisu", async () => {
    ownEvent.value = null;
    expect(await setInvoiceIssued("ev1", ORDER_ID, true)).toEqual({ ok: false, message: "Brak dostępu." });
    ownEvent.value = { id: "ev1" };
    user.value = null;
    expect(await setInvoiceIssued("ev1", ORDER_ID, true)).toEqual({ ok: false, message: "Brak dostępu." });
    expect(updates()).toHaveLength(0);
    expect(revalidated).toHaveLength(0);
  });

  it("niepoprawny identyfikator zamówienia: bez zapytań", async () => {
    expect(await setInvoiceIssued("ev1", "1; drop", true)).toMatchObject({ ok: false });
    expect(getOwnEvent).not.toHaveBeenCalled();
    expect(db.calls).toHaveLength(0);
  });

  it("już oznaczone wcześniej: sukces z pierwszą datą (bez nadpisania)", async () => {
    db.results["orders:update"] = () => ({ data: [], error: null });
    db.results["orders:select"] = () => ({
      data: { id: ORDER_ID, invoice_issued_at: "2026-12-01T10:00:00.000Z", invoice_data: { v: 1 }, status: "paid" },
      error: null,
    });
    expect(await setInvoiceIssued("ev1", ORDER_ID, true)).toEqual({ ok: true, issuedAt: "2026-12-01T10:00:00.000Z" });
  });

  it("zamówienie nieopłacone albo bez prośby o fakturę: czytelny błąd", async () => {
    db.results["orders:update"] = () => ({ data: [], error: null });
    db.results["orders:select"] = () => ({ data: { id: ORDER_ID, invoice_issued_at: null, invoice_data: { v: 1 }, status: "cancelled" }, error: null });
    expect(await setInvoiceIssued("ev1", ORDER_ID, true)).toMatchObject({ ok: false, message: expect.stringContaining("nie jest opłacone") });
    db.results["orders:select"] = () => ({ data: { id: ORDER_ID, invoice_issued_at: null, invoice_data: null, status: "paid" }, error: null });
    expect(await setInvoiceIssued("ev1", ORDER_ID, true)).toMatchObject({ ok: false, message: expect.stringContaining("prośbą o fakturę") });
    expect(revalidated).toHaveLength(0);
  });

  it("migracja niewgrana (brak kolumny): komunikat o aktualizacji bazy", async () => {
    for (const code of ["42703", "PGRST204"]) {
      db.results["orders:update"] = () => ({ data: null, error: { code } });
      expect(await setInvoiceIssued("ev1", ORDER_ID, true)).toMatchObject({ ok: false, message: expect.stringContaining("aktualizacji bazy") });
    }
  });
});
