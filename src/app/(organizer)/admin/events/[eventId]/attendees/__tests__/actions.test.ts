import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("next/headers", () => ({ headers: async () => new Headers() }));

const EVENT = { id: "e1", slug: "forum" };
const state = {
  event: EVENT as typeof EVENT | null,
  updateResult: { data: null, error: null } as { data: unknown; error: unknown },
};
const updates: unknown[] = [];

vi.mock("@/lib/events", () => ({ getOwnEvent: async () => state.event }));
vi.mock("@/lib/attendee-deletion", () => ({ deleteAttendeeCompletely: vi.fn() }));
const queueEmail = vi.fn(async (_job: Record<string, unknown>) => {});
vi.mock("@/lib/email/outbox", () => ({
  queueAttendeeEmail: (job: Record<string, unknown>) => queueEmail(job),
}));
vi.mock("@/lib/request-origin", () => ({ getOrigin: () => "https://example.test" }));
// duplicate-registration importuje access-link (wysyłka maili, middleware) — tu niepotrzebne.
vi.mock("@/lib/access-link", () => ({ escapeLike: (s: string) => s, requestAccessLinkForEmail: vi.fn() }));

function makeClient() {
  const q = {
    update: (payload: unknown) => {
      updates.push(payload);
      return q;
    },
    eq: () => q,
    select: () => q,
    single: async () => state.updateResult,
    then: (resolve: (v: unknown) => unknown) => Promise.resolve(state.updateResult).then(resolve),
  };
  return { from: () => q };
}
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => makeClient() }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => makeClient() }));

const { approveAttendee, updateAttendeeAsOrganizer } = await import("../actions");

const CONFLICT = {
  code: "23505",
  message: 'duplicate key value violates unique constraint "attendees_event_email_active_key"',
  details: "Key (event_id, lower(btrim(email)))=(e1, jan@example.com) already exists.",
};

function form(fields: Record<string, string>) {
  const fd = new FormData();
  for (const [k, v] of Object.entries(fields)) fd.set(k, v);
  return fd;
}

beforeEach(() => {
  state.event = EVENT;
  state.updateResult = { data: null, error: null };
  updates.length = 0;
  queueEmail.mockClear();
});

describe("approveAttendee", () => {
  it("zwraca komunikat o aktywnym zgłoszeniu przy konflikcie adresu e-mail", async () => {
    state.updateResult = { data: null, error: CONFLICT };
    const res = await approveAttendee("e1", "a1");
    expect(res).toEqual({
      status: "error",
      message: "Ten adres e-mail ma już aktywne zgłoszenie na to wydarzenie.",
    });
    expect(queueEmail).not.toHaveBeenCalled();
  });

  it("inny błąd 23505 (nie indeks adresu) daje ogólny komunikat", async () => {
    state.updateResult = { data: null, error: { code: "23505", message: "attendees_qr_code_token_key", details: "" } };
    const res = await approveAttendee("e1", "a1");
    expect(res.message).toBe("Nie udało się zatwierdzić uczestnika. Spróbuj ponownie.");
  });

  it("sukces bez zmian", async () => {
    state.updateResult = {
      data: { email: "jan@example.com", first_name: "Jan", qr_code_token: "q", check_in_token: "c" },
      error: null,
    };
    const res = await approveAttendee("e1", "a1");
    expect(res).toEqual({ status: "success", message: "Uczestnik zatwierdzony." });
    expect(queueEmail).toHaveBeenCalledTimes(1);
    expect(queueEmail).toHaveBeenCalledWith({
      kind: "attendee_confirmation",
      eventId: "e1",
      attendeeId: "a1",
      to: "jan@example.com",
      firstName: "Jan",
      templateType: "registration_approved",
      origin: "https://example.test",
    });
  });
});

describe("updateAttendeeAsOrganizer", () => {
  it("zwraca komunikat o innym aktywnym uczestniku przy konflikcie adresu e-mail", async () => {
    state.updateResult = { data: null, error: CONFLICT };
    const res = await updateAttendeeAsOrganizer("e1", "a1", form({ email: "jan@example.com" }));
    expect(res).toEqual({
      status: "error",
      message: "Ten adres e-mail jest już przypisany do innego aktywnego uczestnika tego wydarzenia.",
    });
  });

  it("inny błąd daje ogólny komunikat", async () => {
    state.updateResult = { data: null, error: { code: "42501", message: "denied" } };
    const res = await updateAttendeeAsOrganizer("e1", "a1", form({ email: "jan@example.com" }));
    expect(res.message).toBe("Nie udało się zaktualizować danych. Spróbuj ponownie.");
  });

  it("zapisuje adres przycięty i małymi literami", async () => {
    const res = await updateAttendeeAsOrganizer(
      "e1",
      "a1",
      form({ email: "  Jan.Kowalski@Example.COM ", first_name: " Jan " }),
    );
    expect(res.status).toBe("success");
    expect(updates[0]).toMatchObject({ email: "jan.kowalski@example.com", first_name: "Jan" });
  });

  it("odrzuca niepoprawny adres bez zapisu", async () => {
    const res = await updateAttendeeAsOrganizer("e1", "a1", form({ email: "nie-email" }));
    expect(res).toEqual({ status: "error", message: "Podaj poprawny adres e-mail." });
    expect(updates).toHaveLength(0);
  });

  it("pusty adres nadal jest wymagany", async () => {
    const res = await updateAttendeeAsOrganizer("e1", "a1", form({ email: "   " }));
    expect(res.message).toBe("Adres e-mail jest wymagany.");
  });
});
