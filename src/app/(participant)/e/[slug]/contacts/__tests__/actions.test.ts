import { beforeEach, describe, expect, it, vi } from "vitest";
import { createDbMock } from "@/lib/__tests__/helpers/db-mock";
import { TRANSIENT_MESSAGE, TransientDbError } from "@/lib/db-errors";

// Kontakty: chwilowy błąd bazy NIE może udawać „Sesja wygasła” ani „Nie znaleziono…”.

const db = createDbMock();
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => db.client }));
const session = { fail: false, attendee: { id: "me", event_id: "ev" } as { id: string; event_id: string } | null };
vi.mock("@/lib/attendee-session", () => ({
  getCurrentAttendee: async () => {
    if (session.fail) throw new TransientDbError("attendee", "57014");
    return session.attendee;
  },
}));
vi.mock("@/lib/gamification", () => ({ checkNetworkingQuestProgress: async () => {} }));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));

const actions = await import("../actions");
const DB_ERROR = { data: null, error: { code: "57014", message: "timeout" } };
const TRANSIENT = { status: "error", message: TRANSIENT_MESSAGE, retryable: true };

beforeEach(() => {
  db.reset();
  session.fail = false;
  session.attendee = { id: "me", event_id: "ev" };
});

describe("akcje kontaktów — błąd bazy", () => {
  it("błąd odczytu sesji → komunikat chwilowy we wszystkich akcjach", async () => {
    session.fail = true;
    await expect(actions.sendContactRequest("expo", "other")).resolves.toEqual(TRANSIENT);
    await expect(actions.respondToContactRequest("expo", "r1", true)).resolves.toEqual(TRANSIENT);
    await expect(actions.updateContactNote("expo", "r1", "x")).resolves.toEqual(TRANSIENT);
    await expect(actions.setContactFollowedUp("expo", "r1", true)).resolves.toEqual(TRANSIENT);
    expect(db.writes()).toHaveLength(0);
  });

  it("sendContactRequest: błąd odczytu odbiorcy → chwilowy, nie „Nie znaleziono”", async () => {
    db.results["attendees:select"] = () => DB_ERROR;
    await expect(actions.sendContactRequest("expo", "other")).resolves.toEqual(TRANSIENT);
    expect(db.writes()).toHaveLength(0);
  });

  it("sendContactRequest: brak odbiorcy (odczyt udany) → „Nie znaleziono takiego uczestnika.”", async () => {
    const res = await actions.sendContactRequest("expo", "other");
    expect(res.message).toBe("Nie znaleziono takiego uczestnika.");
  });

  it("sendContactRequest: błąd odczytu prośby odwrotnej → chwilowy, bez wstawiania drugiej prośby", async () => {
    db.results["attendees:select"] = () => ({ data: { id: "other" }, error: null });
    db.results["contact_requests:select"] = () => DB_ERROR;
    await expect(actions.sendContactRequest("expo", "other")).resolves.toEqual(TRANSIENT);
    expect(db.writes()).toHaveLength(0);
  });

  it("updateContactNote / setContactFollowedUp: błąd odczytu kontaktu → chwilowy, nie „Nie znaleziono tego kontaktu.”", async () => {
    db.results["contact_requests:select"] = () => DB_ERROR;
    await expect(actions.updateContactNote("expo", "r1", "x")).resolves.toEqual(TRANSIENT);
    await expect(actions.setContactFollowedUp("expo", "r1", true)).resolves.toEqual(TRANSIENT);
    expect(db.writes()).toHaveLength(0);
  });

  it("brak kontaktu (odczyt udany) → nadal „Nie znaleziono tego kontaktu.”", async () => {
    expect((await actions.updateContactNote("expo", "r1", "x")).message).toBe("Nie znaleziono tego kontaktu.");
  });

  it("brak sesji (odczyt udany) → nadal „Sesja wygasła”", async () => {
    session.attendee = null;
    expect((await actions.sendContactRequest("expo", "other")).message).toBe("Sesja wygasła. Odśwież stronę.");
  });
});
