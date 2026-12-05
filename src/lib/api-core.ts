// API organizatora (/api/v1) — czysta logika: klucze, paginacja, kształt odpowiedzi.
import { createHash, randomBytes } from "node:crypto";

export const API_KEY_PREFIX = "evk_";
const KEY_PATTERN = /^evk_[A-Za-z0-9_-]{40,60}$/;

/** Nowy klucz: pokazywany raz; w bazie tylko skrót i widoczny początek. */
export function generateApiKey(): { key: string; prefix: string; hash: string } {
  const key = `${API_KEY_PREFIX}${randomBytes(32).toString("base64url")}`;
  return { key, prefix: key.slice(0, 12), hash: hashApiKey(key) };
}

export function hashApiKey(key: string): string {
  return createHash("sha256").update(key).digest("hex");
}

/** Klucz z nagłówka „Authorization: Bearer evk_…” albo null. */
export function bearerKey(header: string | null): string | null {
  const match = /^Bearer\s+(\S+)\s*$/i.exec(header ?? "");
  if (!match) return null;
  return KEY_PATTERN.test(match[1]) ? match[1] : null;
}

export const API_PAGE_MAX = 200;
export const API_PAGE_DEFAULT = 50;

/** limit (1–200, domyślnie 50) i offset (≥ 0) z parametrów zapytania. */
export function parsePage(params: URLSearchParams): { limit: number; offset: number } {
  const limit = Number.parseInt(params.get("limit") ?? "", 10);
  const offset = Number.parseInt(params.get("offset") ?? "", 10);
  return {
    limit: Number.isFinite(limit) ? Math.min(Math.max(limit, 1), API_PAGE_MAX) : API_PAGE_DEFAULT,
    offset: Number.isFinite(offset) && offset > 0 ? offset : 0,
  };
}

export type ApiErrorCode =
  | "unauthorized"
  | "forbidden"
  | "plan_required"
  | "not_found"
  | "invalid_request"
  | "rate_limited"
  | "limit_reached"
  | "event_suspended"
  | "server_error";

/**
 * Odpowiedź JSON API z jawnym kodowaniem UTF-8. Bez „charset” część klientów (np. Windows
 * PowerShell 5) czyta treść jako ISO-8859-1 i psuje polskie znaki („Łódź” → „Å�Ã³dÅº”).
 */
export function apiJson(body: unknown, init: { status?: number; headers?: Record<string, string> } = {}): Response {
  return new Response(JSON.stringify(body), {
    status: init.status ?? 200,
    headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", ...init.headers },
  });
}

export function apiError(status: number, code: ApiErrorCode, message: string, headers?: Record<string, string>): Response {
  return apiJson({ error: { code, message } }, { status, headers });
}

export function apiList<T>(data: T[], page: { limit: number; offset: number }, total: number | null): Response {
  return apiJson(
    {
      data,
      pagination: {
        limit: page.limit,
        offset: page.offset,
        total,
        has_more: total == null ? data.length === page.limit : page.offset + data.length < total,
      },
    },
  );
}

/** Prosty limit zapytań na klucz (okno minutowe w pamięci instancji). */
export function createRateLimiter(perMinute: number, now: () => number = Date.now) {
  const windows = new Map<string, { start: number; count: number }>();
  return (id: string): { ok: boolean; retryAfter: number } => {
    const t = now();
    const w = windows.get(id);
    if (!w || t - w.start >= 60_000) {
      windows.set(id, { start: t, count: 1 });
      return { ok: true, retryAfter: 0 };
    }
    w.count += 1;
    if (w.count > perMinute) return { ok: false, retryAfter: Math.ceil((w.start + 60_000 - t) / 1000) };
    return { ok: true, retryAfter: 0 };
  };
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export type NewAttendeeInput = {
  email: string;
  firstName: string;
  lastName: string;
  company: string | null;
  jobTitle: string | null;
  sendTicket: boolean;
};

/** Treść POST /attendees: email i first_name wymagane; pozostałe opcjonalne. */
export function parseNewAttendee(body: unknown): { ok: true; value: NewAttendeeInput } | { ok: false; message: string } {
  if (!body || typeof body !== "object" || Array.isArray(body)) return { ok: false, message: "Treść musi być obiektem JSON." };
  const b = body as Record<string, unknown>;
  const str = (key: string, max = 200) => (typeof b[key] === "string" ? (b[key] as string).trim().slice(0, max) : "");
  const email = str("email").toLowerCase();
  const firstName = str("first_name");
  if (!EMAIL.test(email)) return { ok: false, message: "Pole email jest wymagane i musi być poprawnym adresem." };
  if (!firstName) return { ok: false, message: "Pole first_name jest wymagane." };
  if (b.send_ticket !== undefined && typeof b.send_ticket !== "boolean") {
    return { ok: false, message: "Pole send_ticket musi być wartością true albo false." };
  }
  return {
    ok: true,
    value: {
      email,
      firstName,
      lastName: str("last_name"),
      company: str("company") || null,
      jobTitle: str("job_title") || null,
      sendTicket: b.send_ticket !== false,
    },
  };
}

type AttendeeRow = {
  id: string;
  first_name: string | null;
  last_name: string | null;
  email: string | null;
  company: string | null;
  job_title: string | null;
  status: string;
  checked_in_at: string | null;
  created_at: string;
  imported_at?: string | null;
  ticket_sent_at?: string | null;
};

/** Uczestnik w API: bez tokenów QR i danych profilu networkingu. */
export function apiAttendee(a: AttendeeRow) {
  return {
    id: a.id,
    email: a.email,
    first_name: a.first_name,
    last_name: a.last_name,
    company: a.company,
    job_title: a.job_title,
    status: a.status,
    checked_in_at: a.checked_in_at,
    registered_at: a.created_at,
    source: a.imported_at ? "import" : "registration",
    ticket_sent_at: a.ticket_sent_at ?? null,
  };
}

export const ATTENDEE_API_COLUMNS =
  "id, first_name, last_name, email, company, job_title, status, checked_in_at, created_at, imported_at, ticket_sent_at";

export const ATTENDEE_STATUSES = ["pending", "approved", "rejected"] as const;

type EventRow = {
  id: string;
  name: string;
  slug: string;
  status: string;
  starts_at: string | null;
  ends_at: string | null;
  timezone: string | null;
  location: string | null;
  registration_open: boolean;
  requires_approval: boolean;
};

export function apiEventShape(e: EventRow, url: string) {
  return {
    id: e.id,
    name: e.name,
    slug: e.slug,
    status: e.status,
    starts_at: e.starts_at,
    ends_at: e.ends_at,
    timezone: e.timezone,
    location: e.location,
    registration_open: e.registration_open,
    requires_approval: e.requires_approval,
    url,
  };
}
