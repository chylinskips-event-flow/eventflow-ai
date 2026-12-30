import { beforeEach, describe, expect, it, vi } from "vitest";

// Czyją rezerwację dotyczy strona odwołania: link z maila, sesja, rezerwacja już odwołana.

type Row = { id: string; status: string; qr_code_token: string; cancelled_at?: string };
const jar = new Map<string, string>();
const rows = new Map<string, Row>();
const ctx = { current: null as Row | null };
const clearSession = vi.fn();

vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (name: string) => (jar.has(name) ? { name, value: jar.get(name)! } : undefined),
    set: (name: string, value: string) => void jar.set(name, value),
  }),
}));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => ({}) }));
vi.mock("@/lib/attendee-session", () => ({
  ATTENDEE_TOKEN_COOKIE: "legacy",
  attendeeCookieName: (id: string) => `session_${id}`,
  clearAttendeeSession: (...a: unknown[]) => clearSession(...a),
  getAttendeeByTokenAndSlug: async (token: string) => rows.get(token) ?? null,
  getCurrentAttendee: async () => ctx.current,
}));

const { finishCancellationSession, getCancellationAttendee } = await import("@/lib/cancel-session");
const { buildCancelLink } = await import("@/lib/cancel-link");

const event = { id: "ev1", slug: "expo" };
const add = (id: string, status: string): Row => {
  const row = { id, status, qr_code_token: `tok-${id}` };
  rows.set(row.qr_code_token, row);
  return row;
};

beforeEach(() => {
  jar.clear();
  rows.clear();
  ctx.current = null;
  clearSession.mockReset();
});

describe("getCancellationAttendee", () => {
  it("bez cookie: nikt", async () => {
    expect(await getCancellationAttendee(event)).toBeNull();
  });

  it("oczekujący z linku ma pierwszeństwo przed sesją innej osoby", async () => {
    const pending = add("a", "pending");
    ctx.current = add("b", "approved");
    jar.set("eventflow_cancel_ev1", "tok-a");
    expect(await getCancellationAttendee(event)).toBe(pending);
  });

  it("po ponownym zapisie: aktywna sesja wygrywa z odwołaną rezerwacją z linku", async () => {
    add("a", "rejected");
    ctx.current = add("b", "approved");
    jar.set("eventflow_cancel_ev1", "tok-a");
    expect((await getCancellationAttendee(event))?.id).toBe("b");
  });

  it("tuż po odwołaniu: potwierdzenie dla osoby z linku, nie formularz dla innej zalogowanej osoby", async () => {
    add("a", "rejected").cancelled_at = "2027-05-01T10:00:00Z";
    ctx.current = add("b", "approved");
    jar.set("eventflow_cancel_ev1", "tok-a");
    expect((await getCancellationAttendee(event, { justCancelled: true }))?.id).toBe("a");
    // Bez cookie linku dopisek w adresie niczego nie zmienia.
    jar.clear();
    expect((await getCancellationAttendee(event, { justCancelled: true }))?.id).toBe("b");
  });

  it("odwołana rezerwacja bez aktywnej sesji: z linku albo z cookie sesji", async () => {
    add("a", "rejected");
    jar.set("eventflow_cancel_ev1", "tok-a");
    expect((await getCancellationAttendee(event))?.id).toBe("a");
    jar.clear();
    jar.set("session_ev1", "tok-a");
    expect((await getCancellationAttendee(event))?.id).toBe("a");
  });
});

describe("finishCancellationSession", () => {
  it("kończy sesję odwołanej osoby i zostawia cookie do potwierdzenia", async () => {
    jar.set("session_ev1", "tok-a");
    await finishCancellationSession("ev1", "tok-a");
    expect(clearSession).toHaveBeenCalledWith("ev1", "tok-a");
    expect(jar.get("eventflow_cancel_ev1")).toBe("tok-a");
  });

  it("sesja innego uczestnika zostaje", async () => {
    jar.set("session_ev1", "tok-b");
    await finishCancellationSession("ev1", "tok-a");
    expect(clearSession).not.toHaveBeenCalled();
  });
});

it("buildCancelLink: link wejściowy z next", () => {
  expect(buildCancelLink("expo", "tok", "https://eventro.pl")).toBe("https://eventro.pl/expo/a/tok?next=odwolaj");
});
