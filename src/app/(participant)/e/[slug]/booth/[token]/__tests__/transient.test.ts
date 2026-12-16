import { beforeEach, describe, expect, it, vi } from "vitest";
import { createDbMock } from "@/lib/__tests__/helpers/db-mock";
import { TRANSIENT_MESSAGE, TransientDbError } from "@/lib/db-errors";

// Stoisko: chwilowy błąd bazy NIE może udawać „Sesja wygasła” ani „Nie znaleziono stoiska”,
// ani — przez nieodczytane ustawienia eventu — zwykłego check-inu bez punktów.

const db = createDbMock();
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => db.client }));
const state = { attendeeFails: false, partnerFails: false, partner: { id: "p1", event_id: "ev1", name: "Acme" } as unknown };
vi.mock("@/lib/attendee-session", () => ({
  getCurrentAttendee: async () => {
    if (state.attendeeFails) throw new TransientDbError("attendee", "57014");
    return { id: "att1", level: "explorer" };
  },
}));
vi.mock("@/lib/partners", () => ({
  getPartnerByTokenAndEventSlug: async () => {
    if (state.partnerFails) throw new TransientDbError("partner by token", "57014");
    return state.partner;
  },
}));
const getCurrentBoothQuest = vi.fn(async () => null);
vi.mock("@/lib/booth-quest", () => ({ getCurrentBoothQuest: () => getCurrentBoothQuest() }));
vi.mock("@/lib/gamification", () => ({ completeQuest: vi.fn() }));
vi.mock("@/lib/partner-leads", () => ({ isPartnerLeadsEnabled: () => true }));

const { submitBoothVisit } = await import("../actions");
const idle = { status: "idle" as const };
const TRANSIENT = { status: "error", message: TRANSIENT_MESSAGE, retryable: true };

beforeEach(() => {
  db.reset();
  getCurrentBoothQuest.mockClear();
  state.attendeeFails = false;
  state.partnerFails = false;
  state.partner = { id: "p1", event_id: "ev1", name: "Acme" };
});

describe("submitBoothVisit — błąd bazy", () => {
  it("błąd odczytu uczestnika → chwilowy, nie „Sesja wygasła”", async () => {
    state.attendeeFails = true;
    await expect(submitBoothVisit("expo", "tok", idle, new FormData())).resolves.toEqual(TRANSIENT);
  });

  it("błąd odczytu stoiska → chwilowy, nie „Nie znaleziono stoiska”", async () => {
    state.partnerFails = true;
    await expect(submitBoothVisit("expo", "tok", idle, new FormData())).resolves.toEqual(TRANSIENT);
    expect(db.writes()).toHaveLength(0);
  });

  it("brak stoiska (odczyt udany) → nadal „Nie znaleziono stoiska.”", async () => {
    state.partner = null;
    await expect(submitBoothVisit("expo", "tok", idle, new FormData())).resolves.toEqual({
      status: "error",
      message: "Nie znaleziono stoiska.",
    });
  });

  it("błąd odczytu ustawień eventu → chwilowy, bez check-inu bez punktów", async () => {
    db.results["events:select"] = () => ({ data: null, error: { code: "57014" } });
    await expect(submitBoothVisit("expo", "tok", idle, new FormData())).resolves.toEqual(TRANSIENT);
    expect(getCurrentBoothQuest).not.toHaveBeenCalled();
    expect(db.writes()).toHaveLength(0);
  });
});
