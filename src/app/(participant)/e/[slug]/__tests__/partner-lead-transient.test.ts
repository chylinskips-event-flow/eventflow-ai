import { beforeEach, describe, expect, it, vi } from "vitest";
import { TRANSIENT_MESSAGE, TransientDbError } from "@/lib/db-errors";

// Zgoda leadowa: chwilowy błąd bazy przy sesji/stoisku/evencie NIE może udawać
// „Sesja wygasła” ani „Nie znaleziono stoiska”.

const state = { attendeeFails: false, partnerFails: false, eventFails: false };
vi.mock("@/lib/attendee-session", () => ({
  getCurrentAttendee: async () => {
    if (state.attendeeFails) throw new TransientDbError("attendee", "57014");
    return { id: "att1", event_id: "ev1" };
  },
}));
vi.mock("@/lib/partners", () => ({
  getPartnerByTokenAndEventSlug: async () => {
    if (state.partnerFails) throw new TransientDbError("partner by token", "57014");
    return { id: "p1", event_id: "ev1", name: "Acme" };
  },
}));
vi.mock("@/lib/events", () => ({
  getEventBySlugForRegistration: async () => {
    if (state.eventFails) throw new TransientDbError("event", "57014");
    return { id: "ev1", name: "Expo" };
  },
}));
const insert = vi.fn();
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => ({ from: () => ({ insert }) }) }));
vi.mock("@/lib/partner-leads", () => ({
  getActiveConsent: async () => null,
  getPartnerQuestions: async () => [],
  isPartnerLeadsEnabled: () => true,
  logLeadAudit: vi.fn(),
  withdrawConsent: vi.fn(),
}));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));

const { submitPartnerLead, withdrawPartnerConsent } = await import("../partner-lead-actions");
const TRANSIENT = { status: "error", message: TRANSIENT_MESSAGE, retryable: true };
const form = () => {
  const fd = new FormData();
  fd.set("partner_consent", "on");
  return fd;
};

beforeEach(() => {
  state.attendeeFails = false;
  state.partnerFails = false;
  state.eventFails = false;
  insert.mockClear();
});

describe("akcje leadów — błąd bazy", () => {
  it("submitPartnerLead: błąd sesji → chwilowy", async () => {
    state.attendeeFails = true;
    await expect(submitPartnerLead("expo", "tok", { status: "idle" }, form())).resolves.toEqual(TRANSIENT);
  });

  it("submitPartnerLead: błąd odczytu stoiska albo eventu → chwilowy, nie „Nie znaleziono stoiska”", async () => {
    state.partnerFails = true;
    await expect(submitPartnerLead("expo", "tok", { status: "idle" }, form())).resolves.toEqual(TRANSIENT);
    state.partnerFails = false;
    state.eventFails = true;
    await expect(submitPartnerLead("expo", "tok", { status: "idle" }, form())).resolves.toEqual(TRANSIENT);
    expect(insert).not.toHaveBeenCalled();
  });

  it("withdrawPartnerConsent: błąd sesji → chwilowy, nie „Sesja wygasła”", async () => {
    state.attendeeFails = true;
    await expect(withdrawPartnerConsent("expo", "11111111-1111-4111-8111-111111111111")).resolves.toEqual({
      ok: false,
      message: TRANSIENT_MESSAGE,
    });
  });
});
