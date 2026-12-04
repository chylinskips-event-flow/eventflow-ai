import { describe, expect, it } from "vitest";
import {
  apiAttendee,
  apiError,
  apiJson,
  apiList,
  bearerKey,
  createRateLimiter,
  generateApiKey,
  hashApiKey,
  parseNewAttendee,
  parsePage,
} from "@/lib/api-core";

describe("klucze", () => {
  it("nowy klucz: prefiks evk_, skrót SHA-256, widoczny początek; za każdym razem inny", () => {
    const a = generateApiKey();
    const b = generateApiKey();
    expect(a.key).toMatch(/^evk_[A-Za-z0-9_-]{43}$/);
    expect(a.prefix).toBe(a.key.slice(0, 12));
    expect(a.hash).toBe(hashApiKey(a.key));
    expect(a.hash).toMatch(/^[0-9a-f]{64}$/);
    expect(a.key).not.toBe(b.key);
  });

  it("odczyt z nagłówka Authorization", () => {
    const { key } = generateApiKey();
    expect(bearerKey(`Bearer ${key}`)).toBe(key);
    expect(bearerKey(`bearer ${key}`)).toBe(key);
    expect(bearerKey(key)).toBeNull();
    expect(bearerKey("Bearer abc")).toBeNull();
    expect(bearerKey(null)).toBeNull();
  });
});

describe("parsePage", () => {
  it("domyślnie 50, najwyżej 200, offset ≥ 0", () => {
    expect(parsePage(new URLSearchParams())).toEqual({ limit: 50, offset: 0 });
    expect(parsePage(new URLSearchParams("limit=500&offset=20"))).toEqual({ limit: 200, offset: 20 });
    expect(parsePage(new URLSearchParams("limit=0&offset=-5"))).toEqual({ limit: 1, offset: 0 });
    expect(parsePage(new URLSearchParams("limit=abc"))).toEqual({ limit: 50, offset: 0 });
  });
});

describe("parseNewAttendee", () => {
  it("wymagane email i first_name; e-mail małymi literami; send_ticket domyślnie true", () => {
    expect(parseNewAttendee({ email: " Anna@Firma.PL ", first_name: "Anna", company: "Firma" })).toEqual({
      ok: true,
      value: { email: "anna@firma.pl", firstName: "Anna", lastName: "", company: "Firma", jobTitle: null, sendTicket: true },
    });
    expect(parseNewAttendee({ email: "a@b.pl", first_name: "A", send_ticket: false })).toMatchObject({ ok: true, value: { sendTicket: false } });
  });
  it.each([null, [], "x", { first_name: "A" }, { email: "zly", first_name: "A" }, { email: "a@b.pl" }, { email: "a@b.pl", first_name: "A", send_ticket: "tak" }])(
    "odrzuca %j",
    (body) => {
      expect(parseNewAttendee(body).ok).toBe(false);
    },
  );
});

describe("apiAttendee", () => {
  it("bez tokenów QR; źródło z imported_at", () => {
    const out = apiAttendee({
      id: "a1",
      first_name: "Jan",
      last_name: "K",
      email: "j@k.pl",
      company: null,
      job_title: null,
      status: "approved",
      checked_in_at: null,
      created_at: "2026-12-01T10:00:00Z",
      imported_at: "2026-12-01T10:00:00Z",
      ticket_sent_at: null,
      ...({ qr_code_token: "secret", check_in_token: "secret" } as object),
    });
    expect(out).toEqual({
      id: "a1",
      email: "j@k.pl",
      first_name: "Jan",
      last_name: "K",
      company: null,
      job_title: null,
      status: "approved",
      checked_in_at: null,
      registered_at: "2026-12-01T10:00:00Z",
      source: "import",
      ticket_sent_at: null,
    });
    expect(JSON.stringify(out)).not.toContain("secret");
  });
});

describe("createRateLimiter", () => {
  it("limit na minutę na klucz, osobno dla kluczy, reset po minucie", () => {
    let t = 0;
    const limit = createRateLimiter(2, () => t);
    expect(limit("a").ok).toBe(true);
    expect(limit("a").ok).toBe(true);
    const third = limit("a");
    expect(third.ok).toBe(false);
    expect(third.retryAfter).toBe(60);
    expect(limit("b").ok).toBe(true);
    t = 60_000;
    expect(limit("a").ok).toBe(true);
  });
});

describe("kodowanie odpowiedzi", () => {
  it("każda odpowiedź JSON ma charset=utf-8 i bez cache; polskie znaki zostają", async () => {
    const res = apiJson({ data: { name: "Next Stop Łódź" } }, { status: 201 });
    expect(res.status).toBe(201);
    expect(res.headers.get("content-type")).toBe("application/json; charset=utf-8");
    expect(res.headers.get("cache-control")).toBe("no-store");
    const bytes = new Uint8Array(await res.arrayBuffer());
    expect(new TextDecoder("utf-8").decode(bytes)).toContain("Łódź");

    for (const r of [apiError(404, "not_found", "Wydarzenie nie istnieje.", { "Retry-After": "1" }), apiList([], { limit: 50, offset: 0 }, 0)]) {
      expect(r.headers.get("content-type")).toBe("application/json; charset=utf-8");
    }
    expect(apiError(429, "rate_limited", "x", { "Retry-After": "7" }).headers.get("retry-after")).toBe("7");
  });
});
