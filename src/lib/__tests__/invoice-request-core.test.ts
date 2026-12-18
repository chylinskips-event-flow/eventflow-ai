import { describe, expect, it } from "vitest";
import {
  formatNip,
  invoiceAddressLines,
  invoiceCsvRow,
  INVOICE_CSV_HEADER,
  INVOICEABLE_ORDER_STATUSES,
  isInvoiceableOrderStatus,
  isValidPolishNip,
  parseInvoiceForm,
  parseNip,
  parseStoredInvoiceData,
} from "@/lib/invoice-request-core";
import { toExcelCsv } from "@/lib/csv";

// Prośba o fakturę: walidacja NIP (suma kontrolna), formularz kasy po stronie serwera,
// tolerancyjny odczyt zapisanych danych i eksport CSV odporny na formuły.

function form(fields: Record<string, string>) {
  const fd = new FormData();
  for (const [k, v] of Object.entries(fields)) fd.set(k, v);
  return fd;
}

const COMPANY = {
  invoice_requested: "on",
  invoice_type: "company",
  invoice_name: "  Firma   Testowa sp. z o.o. ",
  invoice_nip: "123-456-32-18",
  invoice_street: "ul. Prosta 1/2",
  invoice_postal_code: "00-950",
  invoice_city: "Warszawa",
};

describe("NIP: suma kontrolna", () => {
  it.each(["1234563218", "5260250274", "7740001454", "5261040828"])("poprawny %s", (nip) => {
    expect(isValidPolishNip(nip)).toBe(true);
  });

  it.each([
    ["zła cyfra kontrolna", "1234563219"],
    ["reszta 10 (nigdy poprawny)", "1234567890"],
    ["za krótki", "123456321"],
    ["za długi", "12345632180"],
    ["litery", "12345632AB"],
    ["same zera z błędną sumą", "0000000001"],
  ])("niepoprawny: %s", (_label, nip) => {
    expect(isValidPolishNip(nip)).toBe(false);
  });

  it.each([
    ["123-456-32-18", "1234563218"],
    ["123 456 32 18", "1234563218"],
    ["PL1234563218", "1234563218"],
    ["pl 123-456-32-18", "1234563218"],
    ["123.456.32.18", "1234563218"],
  ])("zapis %s → %s", (raw, value) => {
    expect(parseNip(raw)).toEqual({ ok: true, value, kind: "pl" });
  });

  it("NIP z innego kraju UE: tylko podstawowy format, z prefiksem kraju", () => {
    expect(parseNip("DE 123456789")).toEqual({ ok: true, value: "DE123456789", kind: "eu" });
    expect(parseNip("el123456789")).toEqual({ ok: true, value: "EL123456789", kind: "eu" });
    expect(parseNip("XX123456789").ok).toBe(false);
    expect(parseNip("DE1").ok).toBe(false);
    expect(parseNip("PL1234563219").ok).toBe(false);
    expect(parseNip("").ok).toBe(false);
    expect(parseNip("1".repeat(30)).ok).toBe(false);
  });

  it("numer spoza UE tylko dla kraju innego niż Polska: 4–20 liter i cyfr, bez prefiksu PL", () => {
    expect(parseNip("CHE-123.456.788", { foreign: true })).toEqual({ ok: true, value: "CHE123456788", kind: "foreign" });
    expect(parseNip("NO 123456789", { foreign: true })).toEqual({ ok: true, value: "NO123456789", kind: "foreign" });
    expect(parseNip("1234563218", { foreign: true })).toEqual({ ok: true, value: "1234563218", kind: "pl" });
    expect(parseNip("DE123456789", { foreign: true })).toEqual({ ok: true, value: "DE123456789", kind: "eu" });
    expect(parseNip("NO123456789").ok).toBe(false);
    expect(parseNip("PL123", { foreign: true }).ok).toBe(false);
    expect(parseNip("AB1", { foreign: true }).ok).toBe(false);
    expect(parseNip("<script>", { foreign: true }).ok).toBe(false);
  });

  it("formatowanie: polski 123-456-32-18, unijny bez zmian", () => {
    expect(formatNip("1234563218")).toBe("123-456-32-18");
    expect(formatNip("DE123456789")).toBe("DE123456789");
  });
});

describe("formularz faktury (serwer)", () => {
  const NOW = new Date("2026-12-18T10:00:00.000Z");

  it("bez zaznaczenia: brak faktury", () => {
    expect(parseInvoiceForm(form({ invoice_name: "X" }), "a@b.pl")).toEqual({ ok: true, data: null });
  });

  it("firma: normalizacja spacji, NIP bez separatorów, domyślny kraj i e-mail kupującego", () => {
    expect(parseInvoiceForm(form({ ...COMPANY, invoice_postal_code: "00950" }), " anna@example.com ", NOW)).toEqual({
      ok: true,
      data: {
        v: 1,
        type: "company",
        name: "Firma Testowa sp. z o.o.",
        nip: "1234563218",
        street: "ul. Prosta 1/2",
        postal_code: "00-950",
        city: "Warszawa",
        country: "Polska",
        email: "anna@example.com",
        requested_at: NOW.toISOString(),
      },
    });
  });

  it("osoba prywatna: NIP nie jest wymagany ani zapisywany", () => {
    const r = parseInvoiceForm(form({ ...COMPANY, invoice_type: "person", invoice_name: "Jan Nowak", invoice_nip: "zły" }), "a@b.pl");
    expect(r).toMatchObject({ ok: true, data: { type: "person", nip: null, name: "Jan Nowak" } });
  });

  it("firma zagraniczna: kod pocztowy w formacie kraju, NIP UE", () => {
    const r = parseInvoiceForm(
      form({ ...COMPANY, invoice_nip: "DE123456789", invoice_postal_code: "10115", invoice_city: "Berlin", invoice_country: "Niemcy" }),
      "a@b.pl",
    );
    expect(r).toMatchObject({ ok: true, data: { nip: "DE123456789", postal_code: "10115", country: "Niemcy" } });
  });

  it("znaki sterujące i formatujące (U+202E, U+200B, U+2066…) usunięte z nazwy, adresu i e-maila", () => {
    const r = parseInvoiceForm(
      form({
        ...COMPANY,
        invoice_name: "Firma\u202E\u200B Testowa\u2066 sp.\u0007 z o.o.\u200F",
        invoice_street: "ul.\u200E Prosta\u2069 1/2",
        invoice_city: "War\u200Bszawa",
        invoice_email: "fak\u202Eury@fir\u200Bma.pl",
        invoice_nip: "123\u200B-456-32-18",
      }),
      "a@b.pl",
    );
    expect(r).toMatchObject({
      ok: true,
      data: { name: "Firma Testowa sp. z o.o.", street: "ul. Prosta 1/2", city: "Warszawa", email: "fakury@firma.pl", nip: "1234563218" },
    });
    expect(JSON.stringify(r)).not.toMatch(/\\u(202e|200b|200e|200f|2066|2069|0007)/i);
  });

  it("nazwa z samych znaków niewidocznych: jak pusta", () => {
    const r = parseInvoiceForm(form({ ...COMPANY, invoice_name: "\u202E\u200B\u2066" }), "a@b.pl");
    expect(r).toMatchObject({ ok: false, message: expect.stringContaining("nazwę firmy") });
  });

  it("firma spoza UE: numer podatkowy bez prefiksu UE, gdy kraj nie jest Polską", () => {
    const gb = parseInvoiceForm(
      form({ ...COMPANY, invoice_nip: "GB 123 4567 89", invoice_postal_code: "SW1A 1AA", invoice_city: "London", invoice_country: "Wielka Brytania" }),
      "a@b.pl",
    );
    expect(gb).toMatchObject({ ok: true, data: { nip: "GB123456789", country: "Wielka Brytania" } });
    const us = parseInvoiceForm(
      form({ ...COMPANY, invoice_nip: "12-3456789", invoice_postal_code: "10001", invoice_city: "New York", invoice_country: "USA" }),
      "a@b.pl",
    );
    expect(us).toMatchObject({ ok: true, data: { nip: "123456789" } });
    // Polska: numer spoza UE nie przechodzi (polski NIP z sumą kontrolną).
    const pl = parseInvoiceForm(form({ ...COMPANY, invoice_nip: "GB123456789" }), "a@b.pl");
    expect(pl).toMatchObject({ ok: false, message: expect.stringContaining("spoza UE") });
  });

  it.each([
    [{ invoice_nip: "1234563219" }, "Nieprawidłowy NIP"],
    [{ invoice_name: "" }, "nazwę firmy"],
    [{ invoice_street: "" }, "ulicę"],
    [{ invoice_city: "" }, "miasto"],
    [{ invoice_postal_code: "0-950" }, "00-000"],
    [{ invoice_country: "Niemcy", invoice_postal_code: "<script>" }, "kod pocztowy"],
    [{ invoice_email: "zly@" }, "e-mail"],
    [{ invoice_name: "a".repeat(201) }, "za długa"],
    [{ invoice_street: "a".repeat(201) }, "za długi"],
    [{ invoice_city: "a".repeat(101) }, "za długa"],
    [{ invoice_country: "a".repeat(61) }, "za długa"],
    [{ invoice_email: `${"a".repeat(250)}@b.pl` }, "e-mail"],
  ])("błąd %o", (override, message) => {
    const r = parseInvoiceForm(form({ ...COMPANY, ...override }), "a@b.pl");
    expect(r.ok).toBe(false);
    expect(!r.ok && r.message).toContain(message);
  });
});

describe("odczyt zapisanych danych", () => {
  it("nieznana wersja, brak nazwy albo e-maila, tablica → null", () => {
    expect(parseStoredInvoiceData(null)).toBeNull();
    expect(parseStoredInvoiceData([])).toBeNull();
    expect(parseStoredInvoiceData({ v: 2, name: "A", email: "a@b.pl" })).toBeNull();
    expect(parseStoredInvoiceData({ v: 1, name: "", email: "a@b.pl" })).toBeNull();
    expect(parseStoredInvoiceData({ v: 1, name: "A" })).toBeNull();
  });

  it("osoba prywatna nigdy nie ma NIP-u; długie pola przycięte", () => {
    const d = parseStoredInvoiceData({ v: 1, type: "person", name: "x".repeat(500), nip: "1234563218", email: "a@b.pl" });
    expect(d?.nip).toBeNull();
    expect(d?.name).toHaveLength(200);
  });

  it("adres: kraj pomijany dla Polski", () => {
    expect(invoiceAddressLines({ street: "Prosta 1", postal_code: "00-950", city: "Warszawa", country: "Polska" })).toEqual([
      "Prosta 1",
      "00-950 Warszawa",
    ]);
    expect(invoiceAddressLines({ street: "Hauptstr. 1", postal_code: "10115", city: "Berlin", country: "Niemcy" })).toEqual([
      "Hauptstr. 1",
      "10115 Berlin, Niemcy",
    ]);
  });
});

describe("eksport CSV faktur", () => {
  const order = {
    p24_session_id: "p24_abc",
    p24_order_id: "77",
    status: "refunded",
    total_amount: 12345,
    currency: "PLN",
    buyer_email: "anna@example.com",
    invoice_data: {
      v: 1,
      type: "company",
      name: "=HYPERLINK(\"http://zly.example\";\"klik\")",
      nip: "1234563218",
      street: "+48 Prosta 1",
      postal_code: "00-950",
      city: "@Warszawa",
      country: "Polska",
      email: "-faktury@firma.pl",
    },
  };

  it("wiersz: status, kwota z przecinkiem, NIP sformatowany, data wystawienia", () => {
    const row = invoiceCsvRow(order, { paidAt: "18 gru 2026, 10:00", issuedAt: "19 gru 2026, 09:00", ticketNames: "Normalny" });
    expect(row).toHaveLength(INVOICE_CSV_HEADER.length);
    expect(row?.slice(0, 7)).toEqual(["p24_abc", "77", "zwrócone", "18 gru 2026, 10:00", "123,45", "PLN", "Normalny"]);
    expect(row?.[9]).toBe("123-456-32-18");
    expect(row?.[16]).toBe("19 gru 2026, 09:00");
  });

  it("formuły w danych nabywcy są neutralizowane (CSV injection)", () => {
    const row = invoiceCsvRow(order, { paidAt: "", issuedAt: "", ticketNames: "" })!;
    const csv = toExcelCsv(INVOICE_CSV_HEADER, [row]);
    const cells = csv.split("\r\n")[1];
    expect(cells).toContain(`"'=HYPERLINK(""http://zly.example"";""klik"")"`);
    expect(cells).toContain("'+48 Prosta 1");
    expect(cells).toContain("'@Warszawa");
    expect(cells).toContain("'-faktury@firma.pl");
    expect(cells).not.toMatch(/(^|;)[=+\-@]/);
  });

  it("uszkodzone dane do faktury: brak wiersza", () => {
    expect(invoiceCsvRow({ ...order, invoice_data: { v: 7 } }, { paidAt: "", issuedAt: "", ticketNames: "" })).toBeNull();
  });
});

describe("statusy z fakturą", () => {
  it("tylko opłacone (także bez biletu i zwrócone) — nie porzucone, nieudane ani oczekujące", () => {
    expect([...INVOICEABLE_ORDER_STATUSES]).toEqual(["paid", "paid_overbooked", "refunded"]);
    for (const st of INVOICEABLE_ORDER_STATUSES) expect(isInvoiceableOrderStatus(st)).toBe(true);
    for (const st of ["pending", "cancelled", "failed", "expired", ""]) expect(isInvoiceableOrderStatus(st)).toBe(false);
  });
});
