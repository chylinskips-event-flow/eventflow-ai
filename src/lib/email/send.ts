import { randomUUID } from "node:crypto";
import { Resend, type CreateEmailRequestOptions } from "resend";
import { EMAIL_REPLY_TO, applyEmailRedirect, getFromAddress, getResendApiKey } from "@/lib/email/config";
import { eventBranding, fromWithDisplayName, stripPlatformFooter } from "@/lib/platform-branding";

type Attachment = { filename: string; content: Buffer; contentId?: string };

export type SendAppEmailOptions = {
  /** Klucz idempotencji Resend — ten sam przy ponowieniach jednego logicznego maila (np. `outbox/<id>`). */
  idempotencyKey?: string;
  /** Limit czasu jednego żądania do Resend (ms). */
  timeoutMs?: number;
  /** Liczba ponowień po błędzie przejściowym (429 rate limit, 5xx, sieć/limit czasu). */
  retries?: number;
};

const DEFAULT_TIMEOUT_MS = 10_000;
const DEFAULT_RETRIES = 2;
const BASE_DELAY_MS = 400;
const MAX_JITTER_MS = 250;
const MAX_RETRY_AFTER_MS = 5_000;

/**
 * Błąd wysyłki z Resend. Komunikat zawiera tylko kod i status — bez adresów i treści,
 * więc można go logować. `retryable` mówi, czy ponowienie ma sens (429 rate limit, 5xx, sieć).
 */
export class EmailSendError extends Error {
  readonly code: string;
  readonly statusCode: number | null;
  readonly retryable: boolean;
  constructor(code: string, statusCode: number | null, retryable: boolean) {
    super(`Resend error: ${code} (${statusCode ?? "network"})`);
    this.name = "EmailSendError";
    this.code = code;
    this.statusCode = statusCode;
    this.retryable = retryable;
  }
}

/** Czy błąd wysyłki jest przejściowy (warto spróbować później). Błędy konfiguracji i walidacji — nie. */
export function isRetryableEmailError(e: unknown): boolean {
  if (e instanceof EmailSendError) return e.retryable;
  if (e instanceof Error && e.name === "EmailSendError") return Boolean((e as { retryable?: unknown }).retryable);
  return false;
}

/**
 * Błąd przejściowy wg kodu Resend. Limity dzienne/miesięczne (też 429) i błędy walidacji 4xx
 * nie miną od ponowienia. statusCode null = sieć albo przerwane żądanie (limit czasu).
 */
function isRetryableResendError(name: string, statusCode: number | null): boolean {
  if (name === "daily_quota_exceeded" || name === "monthly_quota_exceeded") return false;
  if (name === "concurrent_idempotent_requests") return true;
  if (statusCode === null) return true;
  if (statusCode === 429) return name === "rate_limit_exceeded";
  return statusCode >= 500;
}

// Jeden klient Resend na proces (leniwie) — zamiast nowego obiektu na każdy mail.
let cachedClient: { key: string; resend: Resend } | null = null;
function resendClient(): Resend {
  const key = getResendApiKey();
  if (!cachedClient || cachedClient.key !== key) cachedClient = { key, resend: new Resend(key) };
  return cachedClient.resend;
}

let sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/** Tylko dla testów: podmiana czekania między ponowieniami. */
export function __setEmailSleepForTests(fn: ((ms: number) => Promise<void>) | null): void {
  sleep = fn ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)));
}

function retryDelayMs(attempt: number, headers: Record<string, string> | null | undefined): number {
  const retryAfter = Number(headers?.["retry-after"]);
  if (Number.isFinite(retryAfter) && retryAfter >= 0) return Math.min(retryAfter * 1000, MAX_RETRY_AFTER_MS);
  return BASE_DELAY_MS * 2 ** attempt + Math.floor(Math.random() * MAX_JITTER_MS);
}

/**
 * Wspólna wysyłka wszystkich maili aplikacyjnych: nadawca z RESEND_FROM, replyTo, klient Resend.
 * Każde żądanie ma limit czasu; błędy przejściowe są ponawiane z tym samym kluczem idempotencji
 * (Resend nie zdubluje maila, jeśli pierwsze żądanie doszło mimo limitu czasu).
 * Rzuca wyjątek przy braku konfiguracji lub błędzie Resend (EmailSendError) — wywołujący decyduje, co dalej.
 */
export async function sendAppEmail(
  params: {
    to: string;
    subject: string;
    html: string;
    attachments?: Attachment[];
    /** Wydarzenie, którego dotyczy mail — przy white-label: nadawca z nazwą wydarzenia, bez stopki platformy. */
    eventId?: string | null;
    /** Adres odpowiedzi (domyślnie kontakt Eventro). */
    replyTo?: string;
  },
  opts: SendAppEmailOptions = {},
) {
  let from = getFromAddress();
  let html = params.html;
  if (params.eventId) {
    const branding = await safeEventBranding(params.eventId);
    if (branding.hidden) {
      html = stripPlatformFooter(html);
      if (branding.eventName) from = fromWithDisplayName(from, branding.eventName);
    }
  }
  const { to, subject } = applyEmailRedirect(params.to, params.subject);
  const resend = resendClient();
  const idempotencyKey = opts.idempotencyKey ?? randomUUID();
  const timeoutMs = opts.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const retries = Math.max(0, opts.retries ?? DEFAULT_RETRIES);
  const payload = {
    from,
    replyTo: params.replyTo ?? EMAIL_REPLY_TO,
    to,
    subject,
    html,
    ...(params.attachments?.length ? { attachments: params.attachments } : {}),
  };

  for (let attempt = 0; ; attempt++) {
    // SDK rozkłada opcje do fetch, więc signal przerywa żądanie (typ PostOptions go nie zna).
    // Przerwane żądanie SDK zwraca jako błąd ze statusCode null — ponawiane jak błąd sieci.
    const requestOptions = {
      idempotencyKey,
      signal: AbortSignal.timeout(timeoutMs),
    } as CreateEmailRequestOptions;
    const { error, headers } = await resend.emails.send(payload, requestOptions);
    if (!error) return;
    // SDK nie gwarantuje pól błędu: brak statusu traktujemy jak błąd sieci (przejściowy), brak nazwy → "unknown".
    const raw = error as { name?: unknown; statusCode?: unknown };
    const statusCode = typeof raw.statusCode === "number" ? raw.statusCode : null;
    const name = typeof raw.name === "string" && raw.name ? raw.name : "unknown";
    const retryable = isRetryableResendError(name, statusCode);
    const sendError = new EmailSendError(name, statusCode, retryable);
    if (!retryable || attempt >= retries) throw sendError;
    console.warn(`[email] send retry ${attempt + 1}/${retries}: ${sendError.code} (${statusCode ?? "network"})`);
    await sleep(retryDelayMs(attempt, headers));
  }
}

/** Błąd odczytu ustawień marki nie może zablokować wysyłki — wtedy mail z oznaczeniami Eventro. */
async function safeEventBranding(eventId: string): Promise<{ hidden: boolean; eventName: string | null }> {
  try {
    return await eventBranding(eventId);
  } catch (err) {
    console.error("[email] branding read failed:", err instanceof Error ? err.message : err);
    return { hidden: false, eventName: null };
  }
}
