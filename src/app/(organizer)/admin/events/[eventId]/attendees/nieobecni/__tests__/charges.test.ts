import { beforeEach, describe, expect, it, vi } from "vitest";
import type { NoShowCharge, NoShowChargeList } from "@/lib/registration-terms";

const PAST = { id: "e1", slug: "forum", status: "completed", starts_at: "2026-05-13T07:00:00Z", ends_at: "2026-05-13T15:00:00Z", timezone: "Europe/Warsaw" };
const own = { event: PAST as Record<string, unknown> | null };
const list = { value: { available: false } as NoShowChargeList | Error };
type MarkFn = (eventId: string, attendeeId: string, on: boolean) => Promise<unknown>;
const setFeeWaived = vi.fn<MarkFn>(async () => ({ ok: true, at: "x" }));
const setFeeInvoiced = vi.fn<MarkFn>(async () => ({ ok: true, at: "x" }));
const revalidated: string[] = [];

vi.mock("@/lib/events", () => ({ getOwnEvent: async () => own.event }));
vi.mock("@/lib/registration-terms", () => ({
  setFeeWaived: (...a: Parameters<MarkFn>) => setFeeWaived(...a),
  setFeeInvoiced: (...a: Parameters<MarkFn>) => setFeeInvoiced(...a),
  getNoShowCharges: async () => {
    if (list.value instanceof Error) throw list.value;
    return list.value;
  },
}));
vi.mock("next/cache", () => ({ revalidatePath: (p: string) => void revalidated.push(p) }));

const { markFeeInvoiced, markFeeWaived } = await import("../actions");
const { GET } = await import("../../nieobecni.csv/route");
const { chargeView } = await import("@/lib/no-show-charges");

const ID = "11111111-1111-4111-8111-111111111111";
const charge = (over: Partial<NoShowCharge> = {}): NoShowCharge => ({
  attendeeId: ID,
  firstName: "Jan",
  lastName: "Testowy",
  email: "jan@example.com",
  company: null,
  reason: "no_show",
  cancelledAt: null,
  state: "to_charge",
  terms: {
    attendeeId: ID,
    eventId: "e1",
    feeNet: 25000,
    currency: "PLN",
    freeCancelUntil: null,
    termsText: "Warunki",
    acceptedAt: "2027-04-01T08:00:00Z",
    approvedAt: "2027-04-01T08:00:00Z",
    invoiceData: {
      v: 1,
      type: "company",
      name: '=HYPERLINK("x")',
      nip: "1234563218",
      street: "Prosta 1",
      postal_code: "00-950",
      city: "Warszawa",
      country: "Polska",
      email: "faktury@example.com",
      requested_at: "",
    },
    lateCancel: false,
    feeWaivedAt: null,
    feeInvoicedAt: null,
  },
  ...over,
});

const csv = () => GET(new Request("https://example.test/"), { params: Promise.resolve({ eventId: "e1" }) });

beforeEach(() => {
  own.event = PAST;
  list.value = { available: false };
  setFeeWaived.mockClear();
  setFeeInvoiced.mockClear();
  revalidated.length = 0;
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("oznaczenia na liście nieobecnych", () => {
  it("zapis w obrębie własnego wydarzenia i odświeżenie listy", async () => {
    expect(await markFeeWaived("e1", ID, true)).toEqual({ ok: true });
    expect(setFeeWaived).toHaveBeenCalledWith("e1", ID, true);
    expect(await markFeeInvoiced("e1", ID, false)).toEqual({ ok: true });
    expect(setFeeInvoiced).toHaveBeenCalledWith("e1", ID, false);
    expect(revalidated).toHaveLength(2);
  });

  it("brak dostępu, zły identyfikator albo trwające wydarzenie: bez zapisu", async () => {
    expect(await markFeeWaived("e1", "1; drop", true)).toMatchObject({ ok: false });
    own.event = null;
    expect(await markFeeWaived("e1", ID, true)).toEqual({ ok: false, message: "Brak dostępu." });
    own.event = { ...PAST, status: "published", ends_at: "2099-01-01T00:00:00Z" };
    expect(await markFeeInvoiced("e1", ID, true)).toMatchObject({ ok: false });
    expect(setFeeWaived).not.toHaveBeenCalled();
    expect(setFeeInvoiced).not.toHaveBeenCalled();
  });

  it("konflikt oznaczeń: czytelny komunikat", async () => {
    setFeeInvoiced.mockResolvedValueOnce({ ok: false, reason: "conflict" });
    expect(await markFeeInvoiced("e1", ID, true)).toMatchObject({ ok: false, message: expect.stringContaining("cofnij") });
    expect(revalidated).toHaveLength(0);
  });
});

describe("eksport nieobecni.csv", () => {
  it("dane do faktury, neutralizacja formuł, bez zwolnionych z opłaty, no-store", async () => {
    list.value = {
      available: true,
      ended: true,
      acceptedCount: 1, checkedInCount: 3,
      charges: [charge(), charge({ lastName: "Zwolniony", state: "waived" })],
    };
    const res = await csv();
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("no-store");
    const text = await res.text();
    expect(text).toContain("250,00");
    expect(text).toContain("123-456-32-18");
    expect(text).toContain("'=HYPERLINK");
    expect(text).not.toContain("Zwolniony");
  });

  it("brak dostępu 404, przed końcem 409, błąd bazy 503", async () => {
    own.event = null;
    expect((await csv()).status).toBe(404);
    own.event = PAST;
    expect((await csv()).status).toBe(404); // baza bez migracji
    list.value = { available: true, ended: false, charges: [] };
    expect((await csv()).status).toBe(409);
    list.value = new Error("db");
    expect((await csv()).status).toBe(503);
  });
});

describe("chargeView", () => {
  it("kwota netto, NIP i adres gotowe do pokazania; brak danych do faktury → null", () => {
    const view = chargeView(charge(), "Europe/Warsaw");
    expect(view).toMatchObject({ name: "Jan Testowy", feeLabel: "250 zł netto + VAT", invoice: { nip: "123-456-32-18" } });
    const base = charge();
    expect(chargeView({ ...base, terms: { ...base.terms, invoiceData: null } }, null).invoice).toBeNull();
  });
});
