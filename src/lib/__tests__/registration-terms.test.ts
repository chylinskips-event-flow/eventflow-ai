import { beforeEach, describe, expect, it, vi } from "vitest";

// Serwerowa część warunków udziału: tolerancja braku migracji, zapis i odwołanie przez RPC,
// lista do obciążenia, oznaczenia organizatora oraz mail z potwierdzeniem odwołania.

type Result = { data?: unknown; error: { code?: string; message?: string } | null; count?: number };
type Call = { table: string; op: string; payload?: unknown; columns?: string; filters: [string, unknown][] };

const db = {
  calls: [] as Call[],
  rpc: [] as { fn: string; args: Record<string, unknown> }[],
  results: {} as Record<string, Result[]>,
  rpcResult: { data: null, error: null } as Result,
};

function from(table: string) {
  const call: Call = { table, op: "select", filters: [] };
  const run = async (): Promise<Result> => {
    db.calls.push(call);
    return db.results[`${table}:${call.op}`]?.shift() ?? { data: null, error: null };
  };
  const filter = (k: string) => (col: string, val: unknown) => (call.filters.push([`${k}:${col}`, val]), b);
  const b: Record<string, unknown> = {
    select: (c?: string) => ((call.columns ??= c), b),
    insert: (p: unknown) => ((call.op = "insert"), (call.payload = p), b),
    update: (p: unknown) => ((call.op = "update"), (call.payload = p), b),
    eq: filter("eq"),
    is: filter("is"),
    gt: filter("gt"),
    not: (col: string) => (call.filters.push([`not:${col}`, null]), b),
    order: () => b,
    limit: () => b,
    maybeSingle: run,
    then: (resolve: (r: Result) => unknown, reject?: (e: unknown) => unknown) => run().then(resolve, reject),
  };
  return b;
}

vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    from,
    rpc: async (fn: string, args: Record<string, unknown>) => (db.rpc.push({ fn, args }), db.rpcResult),
  }),
}));
const queue = vi.fn(async (_job: Record<string, unknown>) => {});
vi.mock("@/lib/email/outbox", () => ({ queueAttendeeEmail: (j: Record<string, unknown>) => queue(j) }));
const send = vi.fn(async (_mail: Record<string, unknown>, _opts?: Record<string, unknown>) => {});
vi.mock("@/lib/email/send", () => ({
  sendAppEmail: (m: Record<string, unknown>, o?: Record<string, unknown>) => send(m, o),
}));
vi.mock("@/lib/email/logo", () => ({ loadEmailLogo: async () => null, logoAttachments: () => [] }));

const lib = await import("@/lib/registration-terms");
const { cancelRegistrationAndNotify } = await import("@/lib/registration-cancel");
const { buildAttendeeCancelledEmail, deliverAttendeeCancelledEmail } = await import("@/lib/email/attendee-cancelled");
const { isActiveEmailConflict } = await import("@/lib/duplicate-registration");
const { isTransientDbError } = await import("@/lib/db-errors");

const EVENT = {
  id: "e1",
  status: "published",
  starts_at: "2027-05-13T07:00:00Z",
  ends_at: "2027-05-13T15:00:00Z",
  no_show_fee_net: 25000,
  free_cancel_days: 3,
  registration_invoice: "required",
};
const ENDED = new Date("2027-05-14T10:00:00Z");
const BEFORE = new Date("2027-04-01T10:00:00Z");
const termsRow = (patch: Record<string, unknown> = {}) => ({
  attendee_id: "a1",
  event_id: "e1",
  fee_net: 25000,
  currency: "PLN",
  free_cancel_until: "2027-05-10T21:59:59.999Z",
  terms_text: "Informacja\n\nZgoda",
  accepted_at: "2027-04-01T10:00:00Z",
  approved_at: "2027-04-01T10:00:00Z",
  invoice_data: null,
  late_cancel: false,
  fee_waived_at: null,
  fee_invoiced_at: null,
  ...patch,
});
const logs: string[] = [];

beforeEach(() => {
  db.calls = [];
  db.rpc = [];
  db.results = {};
  db.rpcResult = { data: null, error: null };
  queue.mockClear();
  send.mockClear();
  logs.length = 0;
  for (const level of ["warn", "error"] as const) {
    vi.spyOn(console, level).mockImplementation((...args: unknown[]) => void logs.push(args.map(String).join(" ")));
  }
});

describe("odczyt warunków", () => {
  it("brak tabeli → null, inny błąd → TransientDbError", async () => {
    db.results["attendee_registration_terms:select"] = [{ error: { code: "PGRST205" } }, { error: { code: "57014" } }];
    expect(await lib.readRegistrationTerms("a1", "e1")).toBeNull();
    await expect(lib.readRegistrationTerms("a1", "e1")).rejects.toSatisfy(isTransientDbError);
  });
});

describe("zapis z warunkami", () => {
  const input = {
    eventId: "e1",
    firstName: "Anna",
    lastName: "Nowak",
    email: "anna@example.com",
    profile: { company: null, job_title: null, industry: null, interests: ["AI"], goal: null },
    marketingConsent: false,
    status: "approved" as const,
    terms: { feeNet: 25000, currency: "PLN", freeCancelUntil: null, termsText: "T", invoiceData: null },
  };

  it("oddaje identyfikator i tokeny", async () => {
    db.rpcResult = { data: { id: "a1", qr_code_token: "q", check_in_token: "c" }, error: null };
    expect(await lib.registerAttendeeWithTerms(input)).toEqual({ data: { id: "a1", qr_code_token: "q", check_in_token: "c" }, error: null });
    expect(db.rpc[0]).toMatchObject({ fn: "register_attendee_with_terms", args: { p_event_id: "e1", p_fee_net: 25000, p_terms_text: "T", p_interests: ["AI"] } });
  });

  it("zajęty adres rozpoznawany przez isActiveEmailConflict", async () => {
    db.rpcResult = {
      data: null,
      error: { code: "23505", message: 'duplicate key value violates unique constraint "attendees_event_email_active_key"' },
    };
    expect(isActiveEmailConflict((await lib.registerAttendeeWithTerms(input)).error)).toBe(true);
  });

  it("brak funkcji = błąd, bez zapisu inną drogą; w logu tylko kod", async () => {
    db.rpcResult = { data: null, error: { code: "PGRST202", message: "anna@example.com" } };
    expect((await lib.registerAttendeeWithTerms(input)).error).toMatchObject({ code: "PGRST202" });
    expect(db.calls).toEqual([]);
    expect(logs.join(" ")).toContain("PGRST202");
    expect(logs.join(" ")).not.toContain("anna@example.com");
  });
});

describe("odwołanie", () => {
  const p = { eventId: "e1", attendee: { id: "a1", email: "anna@example.com", first_name: "Anna" }, origin: "https://eventro.pl" };

  it("mail tylko przy pierwszym odwołaniu", async () => {
    db.rpcResult = { data: { result: "cancelled", late: true }, error: null };
    expect(await cancelRegistrationAndNotify(p)).toEqual({ result: "cancelled", late: true });
    expect(queue).toHaveBeenCalledWith(expect.objectContaining({ kind: "attendee_cancelled", eventId: "e1", attendeeId: "a1" }));
    db.rpcResult = { data: { result: "already_cancelled", late: true }, error: null };
    await cancelRegistrationAndNotify(p);
    expect(queue).toHaveBeenCalledTimes(1);
  });

  it("migracja niewgrana i błąd bazy", async () => {
    db.rpcResult = { data: null, error: { code: "PGRST202" } };
    expect((await lib.cancelAttendeeRegistration("a1", "e1")).result).toBe("unavailable");
    db.rpcResult = { data: null, error: { code: "57014" } };
    expect((await lib.cancelAttendeeRegistration("a1", "e1")).result).toBe("error");
  });
});

describe("dostęp do odwołania", () => {
  const attendee = { id: "a1", status: "approved", checked_in_at: null, imported_at: null, partner_id: null };
  const access = (event = EVENT as Parameters<typeof lib.getCancellationAccess>[0], a = attendee, now = BEFORE) =>
    lib.getCancellationAccess(event, a, now);
  const withTerms = () => (db.results["attendee_registration_terms:select"] = [{ data: termsRow(), error: null }]);

  it("bez kolumn w bazie: brak zapytań i brak opcji", async () => {
    const old = { id: "e1", status: "published", starts_at: EVENT.starts_at, ends_at: EVENT.ends_at };
    expect(await access(old)).toMatchObject({ offered: false, reason: "off" });
    expect(db.calls).toEqual([]);
  });

  it("wydarzenie bez ustawień: tylko osoby z zaakceptowanymi wcześniej warunkami", async () => {
    const off = { ...EVENT, no_show_fee_net: null, registration_invoice: "off" };
    expect(await access(off)).toMatchObject({ offered: false, reason: "off" });
    withTerms();
    expect(await access(off)).toMatchObject({ offered: true });
  });

  it("samodzielny zapis bez warunków — tak; import, partner i bilet — nie", async () => {
    expect(await access()).toMatchObject({ offered: true, terms: null });
    expect(await access(EVENT, { ...attendee, imported_at: "2027-01-01" } as never)).toMatchObject({ reason: "not_self_registered" });
    expect(await access(EVENT, { ...attendee, partner_id: "p1" } as never)).toMatchObject({ reason: "not_self_registered" });
    db.results["tickets:select"] = [{ data: [{ id: "t1" }], error: null }];
    expect(await access()).toMatchObject({ reason: "not_self_registered" });
  });

  it("zameldowany, nieaktywny, po wydarzeniu", async () => {
    withTerms();
    expect(await access(EVENT, { ...attendee, checked_in_at: "x" } as never)).toMatchObject({ reason: "checked_in" });
    withTerms();
    expect(await access(EVENT, { ...attendee, status: "rejected" })).toMatchObject({ reason: "inactive" });
    withTerms();
    expect(await access(EVENT, attendee, ENDED)).toMatchObject({ reason: "ended" });
  });
});

describe("lista do obciążenia", () => {
  const person = (patch: Record<string, unknown> = {}) => ({
    first_name: "Anna",
    last_name: "Nowak",
    email: "anna@example.com",
    company: null,
    status: "approved",
    checked_in_at: null,
    cancelled_at: null,
    ...patch,
  });

  it("przed końcem wydarzenia: bez zapytań i bez osób", async () => {
    expect(await lib.getNoShowCharges(EVENT, BEFORE)).toEqual({ available: true, ended: false, charges: [] });
    expect(db.calls).toEqual([]);
  });

  it("nieobecni i odwołani po terminie, ze stanem; ponowny zapis unieważnia odwołanie", async () => {
    const late = { status: "rejected", cancelled_at: "2027-05-12T10:00:00Z" };
    db.results["attendee_registration_terms:select"] = [
      {
        data: [
          { ...termsRow(), attendee: person() },
          { ...termsRow({ attendee_id: "a2" }), attendee: person({ checked_in_at: "2027-05-13T07:00:00Z", email: "b@x.pl" }) },
          { ...termsRow({ attendee_id: "a3", late_cancel: true, fee_waived_at: "2027-05-14T09:00:00Z" }), attendee: person({ ...late, last_name: "Adamska", email: "c@x.pl" }) },
          { ...termsRow({ attendee_id: "a4", late_cancel: true }), attendee: person({ ...late, email: "B@x.pl" }) },
          { ...termsRow({ attendee_id: "a5" }), attendee: person({ status: "pending", email: "d@x.pl" }) },
          // Zatwierdzony albo zapisany dopiero po wydarzeniu.
          { ...termsRow({ attendee_id: "a6", approved_at: "2027-05-14T09:00:00Z" }), attendee: person({ email: "e@x.pl" }) },
          { ...termsRow({ attendee_id: "a7", accepted_at: "2027-05-14T09:00:00Z", approved_at: "2027-05-14T09:00:00Z" }), attendee: person({ email: "f@x.pl" }) },
        ],
        error: null,
      },
    ];
    db.results["attendees:select"] = [
      { data: [{ id: "a1", email: "anna@example.com" }, { id: "a2", email: "b@x.pl" }], error: null },
      { count: 1, error: null },
    ];
    const list = await lib.getNoShowCharges(EVENT, ENDED);
    if (!list.available || !list.ended) throw new Error("oczekiwana lista");
    expect(list.charges.map((c) => [c.attendeeId, c.reason, c.state])).toEqual([
      ["a3", "late_cancel", "waived"],
      ["a1", "no_show", "to_charge"],
    ]);
    expect(list.checkedInCount).toBe(1);
    expect(list.acceptedCount).toBe(7);
    expect(db.calls.every((c) => c.filters.some(([k, v]) => k === "eq:event_id" && v === "e1"))).toBe(true);
  });
});

describe("oznaczenia organizatora", () => {
  it("zapis zawężony do wydarzenia i tylko dla osób z opłatą", async () => {
    db.results["attendee_registration_terms:update"] = [{ data: [{ attendee_id: "a1" }], error: null }];
    expect(await lib.setFeeInvoiced("e1", "a1", true)).toMatchObject({ ok: true, at: expect.any(String) });
    expect(db.calls[0].filters).toEqual(
      expect.arrayContaining([["eq:event_id", "e1"], ["eq:attendee_id", "a1"], ["not:fee_net", null], ["is:fee_waived_at", null]]),
    );
  });

  it("ponowne oznaczenie zostawia pierwszą datę, konflikt i brak osoby zgłaszane", async () => {
    db.results["attendee_registration_terms:update"] = [{ data: [], error: null }, { data: [], error: null }, { data: [], error: null }];
    db.results["attendee_registration_terms:select"] = [
      { data: termsRow({ fee_waived_at: "2027-05-14T09:00:00Z" }), error: null },
      { data: termsRow({ fee_invoiced_at: "2027-05-14T09:00:00Z" }), error: null },
      { data: null, error: null },
    ];
    expect(await lib.setFeeWaived("e1", "a1", true)).toEqual({ ok: true, at: "2027-05-14T09:00:00Z" });
    expect(await lib.setFeeWaived("e1", "a1", true)).toEqual({ ok: false, reason: "conflict" });
    expect(await lib.setFeeWaived("e1", "a1", false)).toEqual({ ok: false, reason: "not_found" });
  });
});

describe("odwołani na liście uczestników", () => {
  it("data i oznaczenie po terminie; bez migracji pusty wynik bez błędu w logu", async () => {
    db.results["attendees:select"] = [
      { data: [{ id: "a1", cancelled_at: "2027-05-01" }, { id: "a2", cancelled_at: "2027-05-12" }], error: null },
      { data: null, error: { code: "42703" } },
    ];
    db.results["attendee_registration_terms:select"] = [{ data: [{ attendee_id: "a2" }], error: null }];
    expect(await lib.getEventCancellations("e1")).toEqual({
      a1: { cancelledAt: "2027-05-01", late: false },
      a2: { cancelledAt: "2027-05-12", late: true },
    });
    expect(await lib.getEventCancellations("e1")).toEqual({});
    expect(logs).toEqual([]);
  });
});

describe("mail z potwierdzeniem odwołania", () => {
  const job = { eventId: "e1", attendeeId: "a1", to: "anna@example.com", firstName: "Anna" };

  it("wysyła datę w strefie wydarzenia i skutek po terminie", async () => {
    db.results["attendees:select"] = [{ data: { event_id: "e1", status: "rejected", cancelled_at: "2027-05-11T10:00:00Z" }, error: null }];
    db.results["events:select"] = [{ data: { id: "e1", name: "Konferencja", timezone: "Europe/Warsaw" }, error: null }];
    db.results["attendee_registration_terms:select"] = [{ data: termsRow({ late_cancel: true }), error: null }];
    expect(await deliverAttendeeCancelledEmail(job, "outbox/x")).toEqual({ status: "sent" });
    const [mail, opts] = send.mock.calls[0];
    expect(mail).toMatchObject({ to: "anna@example.com", subject: "Rezerwacja odwołana: Konferencja" });
    expect(mail.html).toContain("11 maja 2027, 12:00");
    expect(mail.html).toContain("250 zł netto + VAT");
    expect(opts).toEqual({ idempotencyKey: "outbox/x" });
  });

  it("osoba ponownie zatwierdzona przez organizatora nie dostaje maila", async () => {
    db.results["attendees:select"] = [{ data: { event_id: "e1", status: "approved", cancelled_at: null }, error: null }];
    expect(await deliverAttendeeCancelledEmail(job)).toEqual({ status: "cancelled", reason: "status_changed" });
    expect(send).not.toHaveBeenCalled();
  });

  it("treść użytkownika jest escapowana", () => {
    const { html } = buildAttendeeCancelledEmail({ firstName: "<b>A</b>", eventName: "K & <i>", cancelledAt: "dziś", terms: null });
    expect(html).not.toContain("<b>A</b>");
    expect(html).toContain("K &amp; &lt;i&gt;");
  });
});
