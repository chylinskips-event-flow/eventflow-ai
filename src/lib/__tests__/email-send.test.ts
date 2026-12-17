import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// Odporna wysyłka (send.ts): limit czasu żądania, ponowienia tylko przy błędach przejściowych,
// jeden klucz idempotencji na logiczne wysłanie, błąd bez adresów.

type SendResult = { data: unknown; error: { name: string; statusCode: number | null; message: string } | null; headers: Record<string, string> | null };
const sendMock = vi.fn<(payload: Record<string, unknown>, options: Record<string, unknown>) => Promise<SendResult>>();
const constructed: string[] = [];

vi.mock("resend", () => ({
  Resend: class {
    emails = { send: (p: Record<string, unknown>, o: Record<string, unknown>) => sendMock(p, o) };
    constructor(key: string) {
      constructed.push(key);
    }
  },
}));
vi.mock("@/lib/email/config", () => ({
  EMAIL_REPLY_TO: "kontakt@example.test",
  getFromAddress: () => "Eventro <noreply@example.test>",
  getResendApiKey: () => "re_test",
  applyEmailRedirect: (to: string, subject: string) => ({ to, subject }),
}));
vi.mock("@/lib/platform-branding", () => ({
  eventBranding: async () => ({ hidden: false, eventName: null }),
  fromWithDisplayName: (from: string) => from,
  stripPlatformFooter: (html: string) => html,
}));

const { sendAppEmail, EmailSendError, isRetryableEmailError, __setEmailSleepForTests } = await import("@/lib/email/send");

const ok: SendResult = { data: { id: "m1" }, error: null, headers: {} };
const fail = (name: string, statusCode: number | null, headers: Record<string, string> | null = {}): SendResult => ({
  data: null,
  error: { name, statusCode, message: "x" },
  headers,
});
const MAIL = { to: "anna@example.com", subject: "Bilet", html: "<p>hej</p>" };
const sleeps: number[] = [];

beforeEach(() => {
  sendMock.mockReset();
  sleeps.length = 0;
  __setEmailSleepForTests(async (ms) => void sleeps.push(ms));
  vi.spyOn(console, "warn").mockImplementation(() => {});
});
afterEach(() => {
  __setEmailSleepForTests(null);
  vi.restoreAllMocks();
});

describe("sendAppEmail", () => {
  it("sukces: jedno żądanie z kluczem idempotencji i sygnałem limitu czasu", async () => {
    sendMock.mockResolvedValueOnce(ok);
    await sendAppEmail(MAIL);
    expect(sendMock).toHaveBeenCalledTimes(1);
    const [payload, options] = sendMock.mock.calls[0];
    expect(payload).toMatchObject({ to: "anna@example.com", subject: "Bilet", replyTo: "kontakt@example.test" });
    expect(typeof options.idempotencyKey).toBe("string");
    expect((options.idempotencyKey as string).length).toBeGreaterThan(10);
    expect(options.signal).toBeInstanceOf(AbortSignal);
  });

  it("jeden klient Resend na proces", async () => {
    sendMock.mockResolvedValue(ok);
    const before = constructed.length;
    await sendAppEmail(MAIL);
    await sendAppEmail(MAIL);
    expect(constructed.length - before).toBeLessThanOrEqual(1);
  });

  it("429 rate_limit_exceeded: ponowienie z tym samym kluczem idempotencji", async () => {
    sendMock.mockResolvedValueOnce(fail("rate_limit_exceeded", 429)).mockResolvedValueOnce(ok);
    await sendAppEmail(MAIL, { idempotencyKey: "outbox/1" });
    expect(sendMock).toHaveBeenCalledTimes(2);
    expect(sendMock.mock.calls.map((c) => c[1].idempotencyKey)).toEqual(["outbox/1", "outbox/1"]);
    expect(sleeps).toHaveLength(1);
  });

  it("bez podanego klucza: ponowienia z tym samym wygenerowanym kluczem", async () => {
    sendMock.mockResolvedValueOnce(fail("internal_server_error", 500)).mockResolvedValueOnce(ok);
    await sendAppEmail(MAIL);
    const [k1, k2] = sendMock.mock.calls.map((c) => c[1].idempotencyKey);
    expect(k1).toBe(k2);
  });

  it("nagłówek retry-after (sekundy, maks. 5 s) wyznacza odstęp", async () => {
    sendMock
      .mockResolvedValueOnce(fail("rate_limit_exceeded", 429, { "retry-after": "2" }))
      .mockResolvedValueOnce(fail("rate_limit_exceeded", 429, { "retry-after": "60" }))
      .mockResolvedValueOnce(ok);
    await sendAppEmail(MAIL);
    expect(sleeps).toEqual([2000, 5000]);
  });

  it("limit dzienny (też 429): bez ponowienia, błąd nieprzejściowy", async () => {
    sendMock.mockResolvedValue(fail("daily_quota_exceeded", 429));
    const err = await sendAppEmail(MAIL).catch((e) => e);
    expect(sendMock).toHaveBeenCalledTimes(1);
    expect(err).toBeInstanceOf(EmailSendError);
    expect(err).toMatchObject({ code: "daily_quota_exceeded", statusCode: 429, retryable: false });
    expect(isRetryableEmailError(err)).toBe(false);
  });

  it("błąd walidacji 4xx: bez ponowienia", async () => {
    sendMock.mockResolvedValue(fail("validation_error", 422));
    await expect(sendAppEmail(MAIL)).rejects.toMatchObject({ code: "validation_error", retryable: false });
    expect(sendMock).toHaveBeenCalledTimes(1);
  });

  it("po wyczerpaniu ponowień: błąd przejściowy (retryable)", async () => {
    sendMock.mockResolvedValue(fail("internal_server_error", 503));
    const err = await sendAppEmail(MAIL, { retries: 2 }).catch((e) => e);
    expect(sendMock).toHaveBeenCalledTimes(3);
    expect(isRetryableEmailError(err)).toBe(true);
  });

  it("limit czasu: przerwane żądanie (statusCode null) jest przejściowe", async () => {
    // SDK łapie przerwanie fetch i zwraca błąd bez statusu — tak jak przy zerwanej sieci.
    sendMock.mockImplementation(
      (_p, options) =>
        new Promise((resolve) => {
          const signal = options.signal as AbortSignal;
          signal.addEventListener("abort", () => resolve(fail("application_error", null, null)));
        }),
    );
    const err = await sendAppEmail(MAIL, { timeoutMs: 20, retries: 0 }).catch((e) => e);
    expect(err).toBeInstanceOf(EmailSendError);
    expect(err).toMatchObject({ statusCode: null, retryable: true });
  });

  it("komunikat błędu bez adresów (nadawcy i odbiorcy)", async () => {
    sendMock.mockResolvedValue(fail("invalid_from_address", 403));
    const err = (await sendAppEmail(MAIL).catch((e) => e)) as Error;
    expect(err.message).toBe("Resend error: invalid_from_address (403)");
    expect(err.message).not.toContain("@");
  });

  it("błąd bez statusu (pole brakujące / nie liczba): jak błąd sieci — przejściowy, z ponowieniem", async () => {
    const noStatus = { data: null, error: { name: "application_error", message: "x" }, headers: null } as unknown as SendResult;
    const stringStatus = {
      data: null,
      error: { name: "application_error", statusCode: "500", message: "x" },
      headers: null,
    } as unknown as SendResult;
    sendMock.mockResolvedValueOnce(noStatus).mockResolvedValueOnce(stringStatus);
    const err = await sendAppEmail(MAIL, { retries: 1 }).catch((e) => e);
    expect(sendMock).toHaveBeenCalledTimes(2);
    expect(err).toBeInstanceOf(EmailSendError);
    expect(err).toMatchObject({ code: "application_error", statusCode: null, retryable: true });
    expect(err.message).toBe("Resend error: application_error (network)");
  });

  it("błąd bez nazwy: kod \"unknown\"", async () => {
    const noName = { data: null, error: { statusCode: 422, message: "x" }, headers: {} } as unknown as SendResult;
    sendMock.mockResolvedValue(noName);
    await expect(sendAppEmail(MAIL)).rejects.toMatchObject({ code: "unknown", statusCode: 422, retryable: false });
    expect(sendMock).toHaveBeenCalledTimes(1);
  });

  it("concurrent_idempotent_requests: ponowienie", async () => {
    sendMock.mockResolvedValueOnce(fail("concurrent_idempotent_requests", 409)).mockResolvedValueOnce(ok);
    await sendAppEmail(MAIL);
    expect(sendMock).toHaveBeenCalledTimes(2);
  });
});
