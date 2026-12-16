import { beforeEach, describe, expect, it, vi } from "vitest";
import { createDbMock } from "@/lib/__tests__/helpers/db-mock";
import { TRANSIENT_MESSAGE, TransientDbError } from "@/lib/db-errors";

// Dopasowania: chwilowy błąd bazy → komunikat (nie wyjątek do klienta) i bez kasowania
// zapisanych uzasadnień (ponowne wywołania LLM).

const db = createDbMock();
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => db.client }));
const state = { fail: false };
vi.mock("@/lib/attendee-session", () => ({
  getCurrentAttendee: async () => {
    if (state.fail) throw new TransientDbError("attendee", "57014");
    return { id: "att1", event_id: "ev1", matches_generated_at: null };
  },
}));
vi.mock("@/lib/events", () => ({ getEventBySlugForRegistration: async () => ({ id: "ev1" }) }));
const generateMatchReason = vi.fn();
vi.mock("@/lib/matchmaking", () => ({
  getTopMatches: async () => [{ attendee: { id: "other" }, score: 3 }],
  getCachedMatches: async () => [],
  generateMatchReason: (...a: unknown[]) => generateMatchReason(...a),
}));

const { refreshMatches } = await import("../actions");

beforeEach(() => {
  db.reset();
  state.fail = false;
  generateMatchReason.mockReset();
  generateMatchReason.mockResolvedValue({ reason: null, first_question: null });
});

describe("refreshMatches — błąd bazy", () => {
  it("błąd odczytu sesji → komunikat chwilowy, nie wyjątek", async () => {
    state.fail = true;
    await expect(refreshMatches("expo")).resolves.toEqual({ ok: false, message: TRANSIENT_MESSAGE, retryable: true });
  });

  it("błąd odczytu zapisanych dopasowań → bez kasowania i bez LLM", async () => {
    db.results["match_suggestions:select"] = () => ({ data: null, error: { code: "57014" } });
    await expect(refreshMatches("expo")).resolves.toEqual({ ok: false, message: TRANSIENT_MESSAGE, retryable: true });
    expect(db.writes()).toHaveLength(0);
    expect(generateMatchReason).not.toHaveBeenCalled();
  });

  it("odczyt udany → ok", async () => {
    await expect(refreshMatches("expo")).resolves.toEqual({ ok: true });
  });
});
