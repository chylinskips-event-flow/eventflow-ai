import { beforeEach, describe, expect, it, vi } from "vitest";

// Kolejka maili: prośba o fakturę do organizatora (order_invoice_request). Jeden wiersz na
// zamówienie (stały identyfikator), zapasowa wysyłka bez kolejki z tym samym kluczem idempotencji,
// przetwarzanie z ponowieniami. Atrapa klienta Supabase i wysyłki.

type Result = { data: unknown; error: { code?: string } | null };
type Call = { table: string; op: string; payload?: unknown; filters: [string, unknown][] };

const db = {
  calls: [] as Call[],
  rpcCalls: [] as { fn: string; args: Record<string, unknown> }[],
  insertResult: { data: null, error: null } as Result,
  claimQueue: [] as Result[],
};

function from(table: string) {
  const call: Call = { table, op: "select", filters: [] };
  const run = async (): Promise<Result> => {
    db.calls.push(call);
    if (call.op === "insert") return db.insertResult;
    return { data: null, error: null };
  };
  const filter = (k: string) => (col: string, val: unknown) => (call.filters.push([`${k}:${col}`, val]), b);
  const b: Record<string, unknown> = {
    select: () => b,
    insert: (p: unknown) => ((call.op = "insert"), (call.payload = p), b),
    update: (p: unknown) => ((call.op = "update"), (call.payload = p), b),
    eq: filter("eq"),
    maybeSingle: run,
    then: (resolve: (r: Result) => unknown, reject?: (e: unknown) => unknown) => run().then(resolve, reject),
  };
  return b;
}

vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    from,
    rpc: async (fn: string, args: Record<string, unknown>) => {
      db.rpcCalls.push({ fn, args });
      return db.claimQueue.shift() ?? { data: [], error: null };
    },
  }),
}));

type DeliverJob = { orderId: string; eventId: string; origin: string };
const deliver = vi.fn(async (_job: DeliverJob, _key?: string) => ({ status: "sent" }) as { status: string; reason?: string });
vi.mock("@/lib/email/invoice-request", () => ({
  deliverInvoiceRequestEmail: (job: DeliverJob, key?: string) => deliver(job, key),
}));
vi.mock("@/lib/email/attendee-confirmation", () => ({
  sendAttendeeConfirmationEmail: async () => {},
  sendAttendeePendingApprovalEmail: async () => {},
  sendAttendeeRejectedEmail: async () => {},
}));

const { queueInvoiceRequestEmail, invoiceRequestOutboxId, processOutbox, __setOutboxSchedulerForTests } = await import(
  "@/lib/email/outbox"
);
const { EmailSendError } = await import("@/lib/email/send");

const JOB = { eventId: "ev1", orderId: "11111111-1111-4111-8111-111111111111", origin: "https://eventro.pl" };
let tasks: (() => Promise<void>)[] = [];
const runTasks = async () => {
  const pending = tasks;
  tasks = [];
  for (const t of pending) await t();
};
const logs: string[] = [];
const updates = () => db.calls.filter((c) => c.table === "email_outbox" && c.op === "update");
const invoiceRow = (patch: Record<string, unknown> = {}) => ({
  id: invoiceRequestOutboxId(JOB.orderId),
  kind: "order_invoice_request",
  event_id: "ev1",
  attendee_id: null,
  payload: { orderId: JOB.orderId, origin: JOB.origin },
  status: "sending",
  attempts: 1,
  claim_id: "c1",
  ...patch,
});

beforeEach(() => {
  db.calls = [];
  db.rpcCalls = [];
  db.insertResult = { data: null, error: null };
  db.claimQueue = [];
  deliver.mockReset();
  deliver.mockImplementation(async () => ({ status: "sent" }));
  tasks = [];
  logs.length = 0;
  __setOutboxSchedulerForTests((task) => void tasks.push(task));
  for (const level of ["warn", "error", "log"] as const) {
    vi.spyOn(console, level).mockImplementation((...args: unknown[]) => void logs.push(args.map(String).join(" ")));
  }
});

describe("identyfikator wiersza prośby o fakturę", () => {
  it("stały dla zamówienia, różny dla różnych zamówień, w formacie UUID", () => {
    const a = invoiceRequestOutboxId(JOB.orderId);
    expect(a).toBe(invoiceRequestOutboxId(JOB.orderId));
    expect(a).not.toBe(invoiceRequestOutboxId("22222222-2222-4222-8222-222222222222"));
    expect(a).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-5[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  });
});

describe("queueInvoiceRequestEmail", () => {
  it("zapis w kolejce (bez adresu organizatora w wierszu) i wysyłka tego wiersza po odpowiedzi", async () => {
    await queueInvoiceRequestEmail(JOB);
    const insert = db.calls.find((c) => c.op === "insert");
    expect(insert?.payload).toEqual({
      id: invoiceRequestOutboxId(JOB.orderId),
      kind: "order_invoice_request",
      event_id: "ev1",
      attendee_id: null,
      payload: { orderId: JOB.orderId, origin: JOB.origin },
    });
    db.claimQueue.push({ data: [invoiceRow()], error: null });
    await runTasks();
    expect(db.rpcCalls[0]).toEqual({ fn: "claim_email_outbox", args: { p_id: invoiceRequestOutboxId(JOB.orderId), p_limit: 1 } });
    expect(deliver).toHaveBeenCalledWith(
      { orderId: JOB.orderId, eventId: "ev1", origin: JOB.origin },
      `outbox/${invoiceRequestOutboxId(JOB.orderId)}`,
    );
    expect(updates()[0].payload).toMatchObject({ status: "sent", last_error: null });
  });

  it("drugi zapis dla tego samego zamówienia (23505): bez drugiej wysyłki", async () => {
    db.insertResult = { data: null, error: { code: "23505" } };
    await queueInvoiceRequestEmail(JOB);
    expect(tasks).toHaveLength(0);
    expect(deliver).not.toHaveBeenCalled();
  });

  it("migracja niewgrana (CHECK odrzuca rodzaj albo brak tabeli): wysyłka bez kolejki z kluczem idempotencji wiersza", async () => {
    for (const code of ["23514", "42P01"]) {
      db.insertResult = { data: null, error: { code } };
      await queueInvoiceRequestEmail(JOB);
      await runTasks();
    }
    expect(deliver).toHaveBeenCalledTimes(2);
    for (const [, key] of deliver.mock.calls) expect(key).toBe(`outbox/${invoiceRequestOutboxId(JOB.orderId)}`);
    expect(db.rpcCalls).toHaveLength(0);
  });

  it("nigdy nie rzuca", async () => {
    db.insertResult = { data: null, error: { code: "XX000" } };
    deliver.mockRejectedValueOnce(new Error("boom"));
    await expect(queueInvoiceRequestEmail(JOB)).resolves.toBeUndefined();
    await expect(runTasks()).resolves.toBeUndefined();
  });
});

describe("processOutbox: wiersz prośby o fakturę", () => {
  it("anulowany (np. zamówienie już nieopłacone): status cancelled z powodem", async () => {
    deliver.mockResolvedValueOnce({ status: "cancelled", reason: "status_changed" });
    db.claimQueue.push({ data: [invoiceRow()], error: null });
    const r = await processOutbox({ id: invoiceRequestOutboxId(JOB.orderId) });
    expect(r).toEqual({ sent: 0, failed: 0, retried: 0 });
    expect(updates()[0].payload).toMatchObject({ status: "cancelled", last_error: "status_changed" });
  });

  it("błąd przejściowy Resend: ponowienie później", async () => {
    deliver.mockRejectedValueOnce(new EmailSendError("rate_limit_exceeded", 429, true));
    db.claimQueue.push({ data: [invoiceRow()], error: null });
    const r = await processOutbox({ id: "x" });
    expect(r.retried).toBe(1);
    expect(updates()[0].payload).toMatchObject({ status: "pending", last_error: "rate_limit_exceeded" });
  });

  it("niepoprawny payload: 'failed' bez wysyłki", async () => {
    db.claimQueue.push({ data: [invoiceRow({ payload: { origin: "https://eventro.pl" } })], error: null });
    const r = await processOutbox({ id: "x" });
    expect(r.failed).toBe(1);
    expect(deliver).not.toHaveBeenCalled();
    expect(updates()[0].payload).toMatchObject({ status: "failed", last_error: "invalid_payload" });
  });

  it("w logach tylko kody — bez identyfikatora zamówienia i adresów", async () => {
    deliver.mockRejectedValueOnce(new EmailSendError("validation_error", 422, false));
    db.claimQueue.push({ data: [invoiceRow()], error: null });
    await processOutbox({ id: "x" });
    expect(logs.join("\n")).not.toContain(JOB.orderId);
    expect(logs.join("\n")).not.toContain("@");
  });
});
