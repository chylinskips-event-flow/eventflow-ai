import { beforeEach, describe, expect, it, vi } from "vitest";
import { createDbMock } from "@/lib/__tests__/helpers/db-mock";
import { TRANSIENT_MESSAGE, TransientDbError } from "@/lib/db-errors";

// Profil uczestnika: chwilowy błąd bazy NIE może udawać „Sesja wygasła”, a nieudany zapis
// widoczności NIE może udawać sukcesu.

const db = createDbMock();
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => db.client }));

const session = {
  attendee: { id: "att-1", event_id: "ev-1", avatar_url: null, qr_code_token: "t" } as Record<string, unknown> | null,
  fail: false,
};
vi.mock("@/lib/attendee-session", () => ({
  getCurrentAttendee: async () => {
    if (session.fail) throw new TransientDbError("attendee", "57014");
    return session.attendee;
  },
  clearAttendeeSession: vi.fn(),
}));
vi.mock("@/lib/events", () => ({ getEventBySlugForRegistration: async () => ({ id: "ev-1", required_attendee_fields: null }) }));
vi.mock("@/lib/gamification", () => ({ checkProfileQuestProgress: async () => {} }));
vi.mock("@/lib/attendee-deletion", () => ({ deleteAttendeeCompletely: vi.fn(async () => ({ error: null })) }));
const deletion = { effect: "none", fail: false };
vi.mock("@/lib/registration-terms", () => ({
  getDeletionEffect: async () => {
    if (deletion.fail) throw new TransientDbError("registration terms", "57014");
    return deletion.effect;
  },
}));
vi.mock("@/lib/image-sanitize", () => ({
  IMAGE_SANITIZE_ERROR: "x",
  PUBLIC_IMAGE_SIZES: { logo: { maxWidth: 512, quality: 80 } },
  stripImageMetadata: vi.fn(),
}));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("next/headers", () => ({ headers: async () => new Headers({ host: "eventro.pl" }) }));
const redirect = vi.fn((url: string) => {
  throw new Error(`REDIRECT:${url}`);
});
vi.mock("next/navigation", () => ({ redirect: (url: string) => redirect(url) }));

const actions = await import("../actions");
const { deleteAttendeeCompletely } = await import("@/lib/attendee-deletion");

beforeEach(() => {
  db.reset();
  redirect.mockClear();
  session.fail = false;
  Object.assign(deletion, { effect: "none", fail: false });
  vi.mocked(deleteAttendeeCompletely).mockClear();
  session.attendee = { id: "att-1", event_id: "ev-1", avatar_url: null, qr_code_token: "t" };
});

describe("profil — błąd bazy ≠ wygasła sesja", () => {
  it("updateAttendeeProfile: błąd odczytu uczestnika → komunikat chwilowy, bez zapisu", async () => {
    session.fail = true;
    const res = await actions.updateAttendeeProfile("expo", new FormData());
    expect(res).toEqual({ status: "error", message: TRANSIENT_MESSAGE, retryable: true });
    expect(db.writes()).toHaveLength(0);
  });

  it("updateAttendeeProfile: brak uczestnika (odczyt udany) → nadal „Sesja wygasła”", async () => {
    session.attendee = null;
    const res = await actions.updateAttendeeProfile("expo", new FormData());
    expect(res.message).toBe("Sesja wygasła. Odśwież stronę.");
  });

  it("uploadAttendeeAvatar / removeAttendeeAvatar: błąd bazy → komunikat chwilowy", async () => {
    session.fail = true;
    expect((await actions.uploadAttendeeAvatar("expo", new FormData())).message).toBe(TRANSIENT_MESSAGE);
    expect((await actions.removeAttendeeAvatar("expo")).message).toBe(TRANSIENT_MESSAGE);
  });

  it("deleteMyAttendeeData: błąd bazy → błąd z komunikatem chwilowym, bez przekierowania", async () => {
    session.fail = true;
    await expect(actions.deleteMyAttendeeData("expo")).resolves.toEqual({ error: TRANSIENT_MESSAGE });
    expect(redirect).not.toHaveBeenCalled();
  });
});

describe("deleteMyAttendeeData — opłata za nieobecność", () => {
  it("nierozliczona opłata po terminie: nic nie usunięte, odesłanie do organizatora", async () => {
    deletion.effect = "blocked";
    const { error } = await actions.deleteMyAttendeeData("expo");
    expect(error).toContain("napisz do organizatora");
    expect(deleteAttendeeCompletely).not.toHaveBeenCalled();
    expect(redirect).not.toHaveBeenCalled();
  });

  it("błąd odczytu warunków: nic nie usunięte", async () => {
    deletion.fail = true;
    expect(await actions.deleteMyAttendeeData("expo")).toEqual({ error: TRANSIENT_MESSAGE });
    expect(deleteAttendeeCompletely).not.toHaveBeenCalled();
  });

  it.each(["none", "cancels"])("%s: usuwa jak dotąd", async (effect) => {
    deletion.effect = effect;
    await expect(actions.deleteMyAttendeeData("expo")).rejects.toThrow("deleted=1");
    expect(deleteAttendeeCompletely).toHaveBeenCalledWith("att-1");
  });
});

describe("updateNetworkingVisibility — bez udawania sukcesu", () => {
  it("zapis udany → ok", async () => {
    await expect(actions.updateNetworkingVisibility("expo", false)).resolves.toEqual({ ok: true });
    expect(db.writes()[0]).toMatchObject({ table: "attendees", op: "update", payload: { networking_visible: false } });
  });

  it("błąd zapisu → ok: false (nie rzuca)", async () => {
    db.results["attendees:update"] = () => ({ data: null, error: { code: "57014", message: "timeout" } });
    const res = await actions.updateNetworkingVisibility("expo", true);
    expect(res.ok).toBe(false);
  });

  it("błąd odczytu uczestnika → komunikat chwilowy, bez zapisu", async () => {
    session.fail = true;
    await expect(actions.updateNetworkingVisibility("expo", true)).resolves.toEqual({
      ok: false,
      message: TRANSIENT_MESSAGE,
      retryable: true,
    });
    expect(db.writes()).toHaveLength(0);
  });

  it("brak sesji → ok: false z „Sesja wygasła”", async () => {
    session.attendee = null;
    await expect(actions.updateNetworkingVisibility("expo", true)).resolves.toEqual({
      ok: false,
      message: "Sesja wygasła. Odśwież stronę.",
    });
  });
});
