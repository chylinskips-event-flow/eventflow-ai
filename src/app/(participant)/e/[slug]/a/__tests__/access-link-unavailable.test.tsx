import { describe, it, expect, vi, beforeEach } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { NextRequest } from "next/server";
import { TransientDbError } from "@/lib/db-errors";
import { buildEventInternalPath } from "@/lib/event-url";

// Link wejściowy /e/{slug}/a/{token} przy chwilowej awarii bazy: NIE „Link jest nieprawidłowy”
// z przyciskiem „Zarejestruj się” (to kończyło się podwójnymi rejestracjami), tylko strona
// „Chwilowy problem z połączeniem” z „Spróbuj ponownie” na ten sam link. Ciasteczka bez zmian.

const lookup = vi.fn<(token: string, slug: string) => Promise<unknown>>();
const setCookie = vi.fn();
const eventLookup = vi.fn<(slug: string) => Promise<unknown>>();

vi.mock("@/lib/attendee-session", () => ({
  getAttendeeByTokenAndSlug: (token: string, slug: string) => lookup(token, slug),
  setAttendeeSessionCookie: (...a: unknown[]) => setCookie(...a),
}));
vi.mock("@/lib/request-origin", () => ({ getOrigin: () => "https://eventro.pl" }));
vi.mock("@/lib/events", () => ({ getEventBySlugForRegistration: (slug: string) => eventLookup(slug) }));
vi.mock("next/headers", () => ({ headers: async () => new Headers({ host: "eventro.pl" }) }));

const { GET } = await import("../[token]/route");
const { default: StatusPage } = await import("../status/page");

const TOKEN = "3f2b9c1e-8d4a-4f6b-9c2d-1a2b3c4d5e6f";
const ORIGIN = "https://eventro.pl";
const RETRY_HREF = buildEventInternalPath("expo", `/a/${TOKEN}`, ORIGIN);

async function hit(token: string) {
  const req = new NextRequest(`https://eventro.pl/e/expo/a/${encodeURIComponent(token)}`);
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
  it("błąd bazy: przekierowanie na reason=unavailable z retry, bez ciasteczek", async () => {
    const errorLog = vi.spyOn(console, "error").mockImplementation(() => {});
    lookup.mockRejectedValue(new TransientDbError("attendee by token", "57014"));
    const res = await hit(TOKEN);
    const location = new URL(res.headers.get("location")!);
    expect(location.pathname).toMatch(/\/a\/status$/);
    expect(location.searchParams.get("reason")).toBe("unavailable");
    expect(location.searchParams.get("retry")).toBe(TOKEN);
    expect(res.headers.get("location")).not.toContain("reason=invalid");
    expect(setCookie).not.toHaveBeenCalled();
    expect(res.headers.get("set-cookie")).toBeNull();
    // Token nie trafia do logów.
    expect(JSON.stringify(errorLog.mock.calls)).not.toContain(TOKEN);
    errorLog.mockRestore();
  });

  it("błąd bazy przy tokenie o złym kształcie: unavailable bez retry", async () => {
    const errorLog = vi.spyOn(console, "error").mockImplementation(() => {});
    lookup.mockRejectedValue(new TransientDbError("attendee by token", "57014"));
    const res = await hit("zły token<script>");
    const location = new URL(res.headers.get("location")!);
    expect(location.searchParams.get("reason")).toBe("unavailable");
    expect(location.searchParams.has("retry")).toBe(false);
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

describe("strona /e/{slug}/a/status", () => {
  it("reason=unavailable: komunikat o połączeniu, „Spróbuj ponownie” na ten sam link, bez „Zarejestruj się”", async () => {
    const html = await renderStatus({ reason: "unavailable", retry: TOKEN });
    expect(html).toContain("Chwilowy problem z połączeniem");
    expect(html).toContain("Nie udało się sprawdzić linku. Spróbuj ponownie za chwilę.");
    expect(html).toContain("Spróbuj ponownie");
    expect(html).toContain(`href="${RETRY_HREF}"`);
    expect(html).not.toContain("Zarejestruj się");
    expect(html).not.toContain("Link jest nieprawidłowy");
  });

  it("reason=unavailable z niepoprawnym retry: bez linku ponowienia", async () => {
    const html = await renderStatus({ reason: "unavailable", retry: "javascript:alert(1)" });
    expect(html).toContain("Chwilowy problem z połączeniem");
    expect(html).not.toContain("javascript:");
    expect(html).not.toContain("Zarejestruj się");
  });

  it("błąd bazy przy odczycie wydarzenia: strona statusu i tak się wyświetla", async () => {
    eventLookup.mockRejectedValue(new TransientDbError("event by slug", "57014"));
    const html = await renderStatus({ reason: "unavailable", retry: TOKEN });
    expect(html).toContain("Chwilowy problem z połączeniem");
    expect(html).toContain(`href="${RETRY_HREF}"`);
  });

  it("reason=invalid: bez zmian — „Zarejestruj się”", async () => {
    const html = await renderStatus({ reason: "invalid" });
    expect(html).toContain("Link jest nieprawidłowy");
    expect(html).toContain("Zarejestruj się");
  });
});
