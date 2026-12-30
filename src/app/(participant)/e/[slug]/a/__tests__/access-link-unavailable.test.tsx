import { describe, it, expect, vi, beforeEach } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { NextRequest } from "next/server";
import { TransientDbError } from "@/lib/db-errors";
import { buildEventInternalPath } from "@/lib/event-url";

// Link wejściowy /e/{slug}/a/{token} przy chwilowej awarii bazy: NIE „Link jest nieprawidłowy”
// z przyciskiem „Zarejestruj się” (to kończyło się podwójnymi rejestracjami), tylko strona
// odpowiedź 503 „Chwilowy problem z połączeniem” pod tym samym adresem (token nie trafia do nowego URL).

const lookup = vi.fn<(token: string, slug: string) => Promise<unknown>>();
const setCookie = vi.fn();
const eventLookup = vi.fn<(slug: string) => Promise<unknown>>();

vi.mock("@/lib/attendee-session", () => ({
  getAttendeeByTokenAndSlug: (token: string, slug: string) => lookup(token, slug),
  setAttendeeSessionCookie: (...a: unknown[]) => setCookie(...a),
}));
vi.mock("@/lib/request-origin", () => ({ getOrigin: () => "https://eventro.pl" }));
vi.mock("@/lib/events", () => ({
  getEventBySlugForRegistration: (slug: string) => eventLookup(slug),
  getRegistrationUnavailableReason: (e: { registration_open?: boolean }) => (e.registration_open ? null : "zamknięta"),
}));
vi.mock("next/headers", () => ({ headers: async () => new Headers({ host: "eventro.pl" }) }));

const { GET } = await import("../[token]/route");
const { default: StatusPage } = await import("../status/page");

const TOKEN = "3f2b9c1e-8d4a-4f6b-9c2d-1a2b3c4d5e6f";
const ORIGIN = "https://eventro.pl";

async function hit(token: string, query = "", cookie?: string) {
  const req = new NextRequest(`https://eventro.pl/e/expo/a/${encodeURIComponent(token)}${query}`, {
    headers: cookie ? { cookie } : {},
  });
  return GET(req, { params: Promise.resolve({ slug: "expo", token }) });
}

async function renderStatus(searchParams: Record<string, string>) {
  const el = await StatusPage({
    params: Promise.resolve({ slug: "expo" }),
    searchParams: Promise.resolve(searchParams),
  });
  return renderToStaticMarkup(el);
}

beforeEach(() => {
  lookup.mockReset();
  setCookie.mockReset();
  eventLookup.mockReset();
  eventLookup.mockResolvedValue({ id: "ev1", name: "Expo", slug: "expo", logo_url: null, starts_at: null, ends_at: null, timezone: null, location: null });
});

describe("GET /e/{slug}/a/{token}", () => {
  it("błąd bazy: 503 pod tym samym adresem, bez przekierowania i bez ciasteczek", async () => {
    const errorLog = vi.spyOn(console, "error").mockImplementation(() => {});
    lookup.mockRejectedValue(new TransientDbError("attendee by token", "57014"));
    const res = await hit(TOKEN);
    expect(res.status).toBe(503);
    expect(res.headers.get("location")).toBeNull();
    expect(res.headers.get("cache-control")).toBe("no-store");
    const html = await res.text();
    expect(html).toContain("Chwilowy problem z połączeniem");
    expect(html).toContain('<a href="">Spróbuj ponownie</a>');
    expect(html).not.toContain("Zarejestruj");
    expect(html).not.toContain(TOKEN);
    expect(setCookie).not.toHaveBeenCalled();
    expect(res.headers.get("set-cookie")).toBeNull();
    // Token nie trafia do logów.
    expect(JSON.stringify(errorLog.mock.calls)).not.toContain(TOKEN);
    errorLog.mockRestore();
  });

  it("inny wyjątek (nie błąd bazy) leci dalej", async () => {
    lookup.mockRejectedValue(new Error("boom"));
    await expect(hit(TOKEN)).rejects.toThrow("boom");
  });

  it("baza sprawna, brak uczestnika: jak dotąd reason=invalid", async () => {
    lookup.mockResolvedValue(null);
    const res = await hit(TOKEN);
    expect(new URL(res.headers.get("location")!).searchParams.get("reason")).toBe("invalid");
  });

  it("zatwierdzony uczestnik: ciasteczko ustawione, przekierowanie na stronę wydarzenia", async () => {
    lookup.mockResolvedValue({ status: "approved", event_id: "ev1" });
    const res = await hit(TOKEN);
    expect(setCookie).toHaveBeenCalledTimes(1);
    expect(new URL(res.headers.get("location")!).pathname).toBe(buildEventInternalPath("expo", "", ORIGIN) || "/");
  });
});

describe("GET /e/{slug}/a/{token}?next=odwolaj (link „Odwołaj rezerwację”)", () => {
  const cancelPath = buildEventInternalPath("expo", "/odwolaj", ORIGIN);

  it("zatwierdzony: sesja i krótkie cookie httpOnly, adres bez tokenu", async () => {
    lookup.mockResolvedValue({ status: "approved", event_id: "ev1" });
    const res = await hit(TOKEN, "?next=odwolaj");
    const location = new URL(res.headers.get("location")!);
    expect(location.origin).toBe(ORIGIN);
    expect(location.pathname).toBe(cancelPath);
    expect(location.href).not.toContain(TOKEN);
    expect(setCookie).toHaveBeenCalledTimes(1);
    const cookie = res.headers.get("set-cookie")!;
    expect(cookie).toContain(`eventflow_cancel_ev1=${TOKEN}`);
    expect(cookie).toMatch(/HttpOnly/i);
    expect(cookie).toMatch(/Max-Age=1800/i);
  });

  it("oczekujący: strona odwołania bez sesji uczestnika", async () => {
    lookup.mockResolvedValue({ status: "pending", event_id: "ev1" });
    const res = await hit(TOKEN, "?next=odwolaj");
    expect(new URL(res.headers.get("location")!).pathname).toBe(cancelPath);
    expect(setCookie).not.toHaveBeenCalled();
    expect(res.headers.get("set-cookie")).toContain("eventflow_cancel_ev1=");
  });

  it("już odwołany: strona z potwierdzeniem; odrzucony przez organizatora: status bez cookie", async () => {
    lookup.mockResolvedValue({ status: "rejected", event_id: "ev1", cancelled_at: "2027-05-01T10:00:00Z" });
    expect(new URL((await hit(TOKEN, "?next=odwolaj")).headers.get("location")!).pathname).toBe(cancelPath);
    lookup.mockResolvedValue({ status: "rejected", event_id: "ev1", cancelled_at: null });
    const res = await hit(TOKEN, "?next=odwolaj");
    expect(new URL(res.headers.get("location")!).searchParams.get("reason")).toBe("rejected");
    expect(res.headers.get("set-cookie")).toBeNull();
  });

  it.each(["https://zly.example", "//zly.example", "/profile", "__proto__", "toString", ""])(
    "next=%s spoza listy: zwykłe wejście do panelu",
    async (next) => {
      lookup.mockResolvedValue({ status: "approved", event_id: "ev1" });
      const res = await hit(TOKEN, `?next=${encodeURIComponent(next)}`);
      expect(res.headers.get("location")).toBe(`${ORIGIN}${buildEventInternalPath("expo", "", ORIGIN) || "/"}`);
    },
  );

  it("zwykły link usuwa cookie z wcześniejszego linku odwołania", async () => {
    lookup.mockResolvedValue({ status: "approved", event_id: "ev1" });
    const res = await hit(TOKEN, "", "eventflow_cancel_ev1=inny");
    expect(res.headers.get("set-cookie")).toMatch(/^eventflow_cancel_ev1=;/);
  });

  it("zwykły link osoby, która odwołała udział: reason=cancelled", async () => {
    lookup.mockResolvedValue({ status: "rejected", event_id: "ev1", cancelled_at: "2027-05-01T10:00:00Z" });
    expect(new URL((await hit(TOKEN)).headers.get("location")!).searchParams.get("reason")).toBe("cancelled");
  });
});

describe("strona /e/{slug}/a/status", () => {
  it("reason=cancelled: „Udział odwołany” zamiast „Brak dostępu”; ponowny zapis, gdy rejestracja otwarta", async () => {
    let html = await renderStatus({ reason: "cancelled" });
    expect(html).toContain("Udział odwołany");
    expect(html).not.toContain("Brak dostępu");
    expect(html).not.toContain("Zapisz się ponownie");
    eventLookup.mockResolvedValue({ id: "ev1", name: "Expo", slug: "expo", registration_open: true });
    html = await renderStatus({ reason: "cancelled" });
    expect(html).toContain("Zapisz się ponownie");
  });


  it("błąd bazy przy odczycie wydarzenia: strona statusu i tak się wyświetla", async () => {
    eventLookup.mockRejectedValue(new TransientDbError("event by slug", "57014"));
    const html = await renderStatus({ reason: "pending" });
    expect(html).toContain("Rejestracja w trakcie weryfikacji");
  });

  it("reason=invalid: bez zmian — „Zarejestruj się”", async () => {
    const html = await renderStatus({ reason: "invalid" });
    expect(html).toContain("Link jest nieprawidłowy");
    expect(html).toContain("Zarejestruj się");
  });
});
