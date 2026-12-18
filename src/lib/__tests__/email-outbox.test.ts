import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// Kolejka maili do uczestników (outbox.ts): zapis + wysyłka po odpowiedzi, ponowienia z odstępem,
// błędy trwałe, anulowanie nieaktualnych, zapasowa wysyłka bez tabeli. Atrapa klienta Supabase.

type Result = { data: unknown; error: { code?: string } | null };
type Call = { table: string; op: string; payload?: unknown; filters: [string, string, unknown][] };

const db = {
  calls: [] as Call[],
  rpcCalls: [] as { fn: string; args: Record<string, unknown> }[],
  insertResult: { data: { id: "ob1" }, error: null } as Result,
  claimQueue: [] as Result[],
  attendee: null as Record<string, unknown> | null,
  attendeeError: null as { code: string } | null,
  event: { id: "ev1", name: "Konf", slug: "konf" } as Record<string, unknown> | null,
  deleteError: null as { code: string } | null,
  throwOnFrom: false,
};

function from(table: string) {
  if (db.throwOnFrom) throw new Error("boom");
  const call: Call = { table, op: "select", filters: [] };
  const run = async (): Promise<Result> => {
    db.calls.push(call);
    if (call.op === "insert") return db.insertResult;
    if (call.op === "delete") return { data: null, error: db.deleteError };
    if (call.op === "update") return { data: null, error: null };
    if (table === "attendees") return { data: db.attendeeError ? null : db.attendee, error: db.attendeeError };
    if (table === "events") return { data: db.event, error: null };
    return { data: null, error: null };
  };
  const filter = (name: string) => (col: string, val: unknown) => (call.filters.push([name, col, val]), b);
  const b: Record<string, unknown> = {
    select: () => b,
    insert: (p: unknown) => ((call.op = "insert"), (call.payload = p), b),
    update: (p: unknown) => ((call.op = "update"), (call.payload = p), b),
    delete: () => ((call.op = "delete"), b),
    eq: filter("eq"),
    in: filter("in"),
    lt: filter("lt"),
    single: run,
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

const mail = {
  confirmation: vi.fn(async (_p: Record<string, unknown>) => {}),
  pending: vi.fn(async (_p: Record<string, unknown>) => {}),
  rejected: vi.fn(async (_p: Record<string, unknown>) => {}),
};
vi.mock("@/lib/email/attendee-confirmation", () => ({
  sendAttendeeConfirmationEmail: (p: Record<string, unknown>) => mail.confirmation(p),
  sendAttendeePendingApprovalEmail: (p: Record<string, unknown>) => mail.pending(p),
  sendAttendeeRejectedEmail: (p: Record<string, unknown>) => mail.rejected(p),
}));

const { queueAttendeeEmail, processOutbox, purgeOldEmailOutbox, outboxBackoffMs, __setOutboxSchedulerForTests } =
  await import("@/lib/email/outbox");
const { EmailSendError } = await import("@/lib/email/send");

const JOB = {
  kind: "attendee_confirmation" as const,
  eventId: "ev1",
  attendeeId: "a1",
  to: "anna@example.com",
  firstName: "Anna",
  templateType: "registration_confirmed" as const,
  origin: "https://eventro.pl",
};
const APPROVED = {
  email: "anna@example.com",
  first_name: "Anna",
  status: "approved",
  qr_code_token: "qr1",
  check_in_token: "ci1",
  event_id: "ev1",
};
const row = (patch: Record<string, unknown> = {}) => ({
  id: "ob1",
  kind: "attendee_confirmation",
  event_id: "ev1",
  attendee_id: "a1",
  payload: { to: "anna@example.com", firstName: "Anna", origin: "https://eventro.pl", templateType: "registration_confirmed" },
  status: "sending",
  attempts: 1,
  claim_id: "c1",
  ...patch,
});
const updates = () => db.calls.filter((c) => c.table === "email_outbox" && c.op === "update");
const logs: string[] = [];
let tasks: (() => Promise<void>)[] = [];
const runTasks = async () => {
  const pending = tasks;
  tasks = [];
  for (const t of pending) await t();
};

beforeEach(() => {
  db.calls = [];
  db.rpcCalls = [];
  db.insertResult = { data: { id: "ob1" }, error: null };
  db.claimQueue = [];
  db.attendee = { ...APPROVED };
  db.attendeeError = null;
  db.event = { id: "ev1", name: "Konf", slug: "konf" };
  db.deleteError = null;
  db.throwOnFrom = false;
  mail.confirmation.mockReset();
  mail.pending.mockReset();
  mail.rejected.mockReset();
  tasks = [];
  logs.length = 0;
  __setOutboxSchedulerForTests((task) => void tasks.push(task));
  for (const level of ["warn", "error", "log"] as const) {
    vi.spyOn(console, level).mockImplementation((...args: unknown[]) => void logs.push(args.map(String).join(" ")));
  }
});
afterEach(() => {
  __setOutboxSchedulerForTests(null);
  vi.restoreAllMocks();
});

describe("queueAttendeeEmail", () => {
  it("zapisuje wiersz (bez wysyłki w trakcie żądania), wysyłka dopiero w zadaniu po odpowiedzi", async () => {
    db.claimQueue.push({ data: [row()], error: null });
    await queueAttendeeEmail(JOB);
    const [insert] = db.calls.filter((c) => c.op === "insert");
    expect(insert).toMatchObject({
      table: "email_outbox",
      payload: {
        kind: "attendee_confirmation",
        event_id: "ev1",
        attendee_id: "a1",
        payload: { to: "anna@example.com", firstName: "Anna", origin: "https://eventro.pl", templateType: "registration_confirmed" },
      },
    });
    // id nadaje aplikacja (UUID) — ten sam trafia do claim.
    const insertedId = (insert.payload as { id: string }).id;
    expect(insertedId).toMatch(/^[0-9a-f-]{36}$/);
    expect(mail.confirmation).not.toHaveBeenCalled();
    expect(tasks).toHaveLength(1);

    await runTasks();
    expect(db.rpcCalls[0]).toEqual({ fn: "claim_email_outbox", args: { p_id: insertedId, p_limit: 1 } });
    // Przy okazji drenaż zaległych.
    expect(db.rpcCalls[1]).toEqual({ fn: "claim_email_outbox", args: { p_id: null, p_limit: 1 } });
    expect(mail.confirmation).toHaveBeenCalledTimes(1);
    expect(mail.confirmation.mock.calls[0][0]).toMatchObject({
      to: "anna@example.com",
      firstName: "Anna",
      qrCodeToken: "qr1",
      checkInToken: "ci1",
      origin: "https://eventro.pl",
      templateType: "registration_confirmed",
      idempotencyKey: "outbox/ob1",
    });
    expect(updates()[0].payload).toMatchObject({ status: "sent", locked_until: null, last_error: null });
  });

  it("brak tabeli (migracja niewgrana): wysyłka po odpowiedzi bez kolejki", async () => {
    db.insertResult = { data: null, error: { code: "PGRST205" } };
    await queueAttendeeEmail(JOB);
    expect(mail.confirmation).not.toHaveBeenCalled();
    await runTasks();
    expect(db.rpcCalls).toHaveLength(0);
    expect(mail.confirmation).toHaveBeenCalledTimes(1);
    expect(mail.confirmation.mock.calls[0][0]).toMatchObject({ to: "anna@example.com", qrCodeToken: "qr1" });
    expect(logs.join("\n")).toContain("PGRST205");
  });

  it("błąd zapisu (mógł się jednak udać): zapasowa wysyłka z kluczem outbox/<id> wstawianego wiersza", async () => {
    // Np. limit czasu po stronie klienta, gdy INSERT już się zatwierdził — późniejsza wysyłka z kolejki
    // ma ten sam klucz idempotencji, więc Resend nie zdubluje maila.
    db.insertResult = { data: null, error: { code: "57014" } };
    await queueAttendeeEmail(JOB);
    const [insert] = db.calls.filter((c) => c.op === "insert");
    const insertedId = (insert.payload as { id: string }).id;
    expect(insertedId).toMatch(/^[0-9a-f-]{36}$/);
    await runTasks();
    expect(db.rpcCalls).toHaveLength(0);
    expect(mail.confirmation).toHaveBeenCalledTimes(1);
    expect(mail.confirmation.mock.calls[0][0]).toMatchObject({ idempotencyKey: `outbox/${insertedId}` });

    // Wiersz jednak istnieje: wysyłka z kolejki używa tego samego klucza.
    db.claimQueue.push({ data: [row({ id: insertedId })], error: null });
    await processOutbox({ id: insertedId });
    expect(mail.confirmation.mock.calls[1][0]).toMatchObject({ idempotencyKey: `outbox/${insertedId}` });
  });

  it("każde zgłoszenie dostaje nowe id", async () => {
    await queueAttendeeEmail(JOB);
    await queueAttendeeEmail(JOB);
    const ids = db.calls.filter((c) => c.op === "insert").map((c) => (c.payload as { id: string }).id);
    expect(new Set(ids).size).toBe(2);
  });

  it("nigdy nie rzuca: wyjątek klienta bazy i błąd wysyłki w zapasowej ścieżce", async () => {
    db.throwOnFrom = true;
    await expect(queueAttendeeEmail(JOB)).resolves.toBeUndefined();
    db.throwOnFrom = false;
    mail.confirmation.mockRejectedValue(new EmailSendError("rate_limit_exceeded", 429, true));
    await expect(runTasks()).resolves.toBeUndefined();
  });

  it("nigdy nie rzuca, gdy planowanie zadania zawiedzie", async () => {
    __setOutboxSchedulerForTests(() => {
      throw new Error("after unavailable");
    });
    await expect(queueAttendeeEmail(JOB)).resolves.toBeUndefined();
  });

  it("poza kontekstem żądania (after() rzuca): zadanie uruchamia się od razu, bez wyjątku", async () => {
    __setOutboxSchedulerForTests(null);
    db.claimQueue.push({ data: [row()], error: null });
    await expect(queueAttendeeEmail(JOB)).resolves.toBeUndefined();
    await vi.waitFor(() => expect(mail.confirmation).toHaveBeenCalledTimes(1));
  });

  it("w logach tylko kody — bez adresu e-mail", async () => {
    db.insertResult = { data: null, error: { code: "57014" } };
    mail.confirmation.mockRejectedValue(new EmailSendError("validation_error", 422, false));
    await queueAttendeeEmail(JOB);
    await runTasks();
    expect(logs.join("\n")).not.toContain("anna@example.com");
  });
});

describe("processOutbox", () => {
  it("brak funkcji claim (migracja niewgrana): zera, bez wyjątku", async () => {
    db.claimQueue.push({ data: null, error: { code: "PGRST202" } });
    expect(await processOutbox({ limit: 5 })).toEqual({ sent: 0, failed: 0, retried: 0 });
  });

  it("claim → wysłany", async () => {
    db.claimQueue.push({ data: [row()], error: null });
    expect(await processOutbox({ id: "ob1" })).toEqual({ sent: 1, failed: 0, retried: 0 });
    const [u] = updates();
    expect(u.payload).toMatchObject({ status: "sent", locked_until: null, last_error: null });
    expect(typeof (u.payload as { sent_at: unknown }).sent_at).toBe("string");
    expect(u.filters).toEqual([
      ["eq", "id", "ob1"],
      ["eq", "status", "sending"],
      ["eq", "claim_id", "c1"],
    ]);
  });

  it("wiersz bez tokenu zajęcia (stara funkcja SQL): bez wysyłki i bez zapisu, przebieg się kończy", async () => {
    db.claimQueue.push({ data: [row({ claim_id: null })], error: null });
    expect(await processOutbox({ id: "ob1" })).toEqual({ sent: 0, failed: 0, retried: 0 });
    expect(mail.confirmation).not.toHaveBeenCalled();
    expect(updates()).toHaveLength(0);
    expect(logs.join("\n")).toContain("claim without claim_id");
  });

  it("wiersz przejęty ponad limit prób: failed bez kolejnej wysyłki", async () => {
    db.claimQueue.push({ data: [row({ attempts: 7 })], error: null });
    expect(await processOutbox({ id: "ob1" })).toEqual({ sent: 0, failed: 1, retried: 0 });
    expect(mail.confirmation).not.toHaveBeenCalled();
    expect(updates()[0].payload).toMatchObject({ status: "failed", last_error: "max_attempts" });
  });

  it("błąd przejściowy: wraca do kolejki z odstępem i kodem błędu", async () => {
    db.claimQueue.push({ data: [row({ attempts: 2 })], error: null });
    mail.confirmation.mockRejectedValue(new EmailSendError("rate_limit_exceeded", 429, true));
    const before = Date.now();
    expect(await processOutbox({ id: "ob1" })).toEqual({ sent: 0, failed: 0, retried: 1 });
    const patch = updates()[0].payload as Record<string, string | null>;
    expect(patch).toMatchObject({ status: "pending", last_error: "rate_limit_exceeded", locked_until: null });
    const next = Date.parse(patch.next_attempt_at as string);
    expect(next - before).toBeGreaterThanOrEqual(5 * 60_000 - 1000);
    expect(next - before).toBeLessThanOrEqual(5 * 60_000 + 5000);
  });

  it("odstępy: 1 min, 5 min, 15 min, 1 h, 3 h", () => {
    expect([1, 2, 3, 4, 5].map((n) => outboxBackoffMs(n) / 60_000)).toEqual([1, 5, 15, 60, 180]);
  });

  it("błąd odczytu z bazy przy wysyłce też jest przejściowy", async () => {
    db.claimQueue.push({ data: [row()], error: null });
    db.attendeeError = { code: "57014" };
    expect(await processOutbox({ id: "ob1" })).toEqual({ sent: 0, failed: 0, retried: 1 });
    expect(updates()[0].payload).toMatchObject({ status: "pending" });
  });

  it("błąd trwały (limit dzienny): failed", async () => {
    db.claimQueue.push({ data: [row()], error: null });
    mail.confirmation.mockRejectedValue(new EmailSendError("daily_quota_exceeded", 429, false));
    expect(await processOutbox({ id: "ob1" })).toEqual({ sent: 0, failed: 1, retried: 0 });
    expect(updates()[0].payload).toMatchObject({ status: "failed", last_error: "daily_quota_exceeded" });
  });

  it("szósta nieudana próba: failed mimo błędu przejściowego", async () => {
    db.claimQueue.push({ data: [row({ attempts: 6 })], error: null });
    mail.confirmation.mockRejectedValue(new EmailSendError("internal_server_error", 500, true));
    expect(await processOutbox({ id: "ob1" })).toEqual({ sent: 0, failed: 1, retried: 0 });
    expect(updates()[0].payload).toMatchObject({ status: "failed", last_error: "internal_server_error" });
  });

  it.each([
    ["potwierdzenie, uczestnik już odrzucony", "attendee_confirmation", "rejected"],
    ["oczekiwanie, uczestnik już zatwierdzony", "attendee_pending", "approved"],
    ["odrzucenie, uczestnik ponownie zatwierdzony", "attendee_rejected", "approved"],
  ])("status uczestnika niezgodny (%s): cancelled, bez wysyłki", async (_label, kind, status) => {
    db.claimQueue.push({ data: [row({ kind })], error: null });
    db.attendee = { ...APPROVED, status };
    expect(await processOutbox({ id: "ob1" })).toEqual({ sent: 0, failed: 0, retried: 0 });
    expect(updates()[0].payload).toMatchObject({ status: "cancelled", last_error: "status_changed" });
    expect(mail.confirmation).not.toHaveBeenCalled();
    expect(mail.pending).not.toHaveBeenCalled();
    expect(mail.rejected).not.toHaveBeenCalled();
  });

  it("uczestnik usunięty: cancelled", async () => {
    db.claimQueue.push({ data: [row()], error: null });
    db.attendee = null;
    await processOutbox({ id: "ob1" });
    expect(updates()[0].payload).toMatchObject({ status: "cancelled", last_error: "attendee_deleted" });
  });

  it("oczekiwanie i odrzucenie: właściwe szablony z kluczem idempotencji", async () => {
    db.claimQueue.push({ data: [row({ id: "p1", kind: "attendee_pending" })], error: null });
    db.claimQueue.push({ data: [row({ id: "r1", kind: "attendee_rejected" })], error: null });
    db.attendee = { ...APPROVED, status: "pending" };
    mail.rejected.mockImplementation(async () => {});
    // Drugi wiersz (odrzucenie) wymaga statusu rejected — podmiana po pierwszej wysyłce.
    mail.pending.mockImplementation(async () => {
      db.attendee = { ...APPROVED, status: "rejected" };
    });
    expect(await processOutbox({ limit: 5 })).toEqual({ sent: 2, failed: 0, retried: 0 });
    expect(mail.pending.mock.calls[0][0]).toMatchObject({ to: "anna@example.com", idempotencyKey: "outbox/p1" });
    expect(mail.rejected.mock.calls[0][0]).toMatchObject({ to: "anna@example.com", idempotencyKey: "outbox/r1" });
  });

  it("zajmuje po jednym wierszu tuż przed wysyłką i kończy, gdy kolejka pusta", async () => {
    const order: string[] = [];
    for (const id of ["x0", "x1", "x2"]) db.claimQueue.push({ data: [row({ id })], error: null });
    mail.confirmation.mockImplementation(async () => void order.push(`send after ${db.rpcCalls.length} claims`));
    expect(await processOutbox({ limit: 50 })).toEqual({ sent: 3, failed: 0, retried: 0 });
    expect(db.rpcCalls.map((c) => c.args.p_limit)).toEqual([1, 1, 1, 1]);
    expect(order).toEqual(["send after 1 claims", "send after 2 claims", "send after 3 claims"]);
  });

  it("limit: nie zajmuje więcej wierszy niż limit", async () => {
    for (const id of ["x0", "x1", "x2"]) db.claimQueue.push({ data: [row({ id })], error: null });
    expect(await processOutbox({ limit: 2 })).toEqual({ sent: 2, failed: 0, retried: 0 });
    expect(db.rpcCalls).toHaveLength(2);
  });

  it("po budżecie czasu: kolejne wiersze nie są już zajmowane", async () => {
    db.claimQueue.push({ data: [row({ attempts: 3 })], error: null });
    expect(await processOutbox({ limit: 5, budgetMs: -1 })).toEqual({ sent: 0, failed: 0, retried: 0 });
    expect(db.rpcCalls).toHaveLength(0);
    db.claimQueue = [
      { data: [row({ id: "x0" })], error: null },
      { data: [row({ id: "x1" })], error: null },
    ];
    const realNow = Date.now;
    let t = realNow();
    vi.spyOn(Date, "now").mockImplementation(() => (t += 30_000));
    expect(await processOutbox({ limit: 5, budgetMs: 45_000 })).toEqual({ sent: 1, failed: 0, retried: 0 });
    expect(db.rpcCalls).toHaveLength(1);
    expect(updates()).toHaveLength(1);
  });
});

describe("purgeOldEmailOutbox", () => {
  it("usuwa wysłane/anulowane po 7 dniach i nieudane po 30", async () => {
    const now = Date.parse("2026-12-17T12:00:00Z");
    await purgeOldEmailOutbox(now);
    const deletes = db.calls.filter((c) => c.op === "delete");
    expect(deletes).toHaveLength(2);
    expect(deletes[0].filters).toEqual([
      ["in", "status", ["sent", "cancelled"]],
      ["lt", "created_at", "2026-12-10T12:00:00.000Z"],
    ]);
    expect(deletes[1].filters).toEqual([
      ["eq", "status", "failed"],
      ["lt", "created_at", "2026-11-17T12:00:00.000Z"],
    ]);
  });

  it("brak tabeli: ostrzeżenie i koniec", async () => {
    db.deleteError = { code: "42P01" };
    await purgeOldEmailOutbox();
    expect(db.calls.filter((c) => c.op === "delete")).toHaveLength(1);
    expect(logs.join("\n")).toContain("table missing");
  });
});

describe("bilet partnera w kolejce", () => {
  it("partnerName i markTicketSent w wierszu; po wysyłce mail z informacją o partnerze i ticket_sent_at", async () => {
    await queueAttendeeEmail({ ...JOB, templateType: "registration_approved", partnerName: "Firma A", markTicketSent: true });
    const [insert] = db.calls.filter((c) => c.op === "insert");
    const insertedId = (insert.payload as { id: string }).id;
    expect((insert.payload as { payload: Record<string, unknown> }).payload).toMatchObject({
      partnerName: "Firma A",
      markTicketSent: true,
    });

    db.claimQueue.push({
      data: [row({ id: insertedId, payload: { ...row().payload, templateType: "registration_approved", partnerName: "Firma A", markTicketSent: true } })],
      error: null,
    });
    await processOutbox({ id: insertedId });
    expect(mail.confirmation.mock.calls[0][0]).toMatchObject({ partnerName: "Firma A", templateType: "registration_approved" });
    const stamp = db.calls.find((c) => c.table === "attendees" && c.op === "update");
    expect(stamp?.payload).toMatchObject({ ticket_sent_at: expect.any(String) });
    expect(stamp?.filters).toContainEqual(["eq", "id", "a1"]);
  });

  it("zwykły mail (bez markTicketSent) nie zmienia ticket_sent_at", async () => {
    db.claimQueue.push({ data: [row()], error: null });
    await processOutbox({ id: "ob1" });
    expect(mail.confirmation).toHaveBeenCalledTimes(1);
    expect(mail.confirmation.mock.calls[0][0].partnerName).toBeUndefined();
    expect(db.calls.some((c) => c.table === "attendees" && c.op === "update")).toBe(false);
  });
});
