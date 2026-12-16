import { beforeEach, describe, expect, it, vi } from "vitest";
import { createDbMock } from "@/lib/__tests__/helpers/db-mock";
import { TRANSIENT_MESSAGE, TransientDbError } from "@/lib/db-errors";

// Skan kodu QR: chwilowy błąd bazy NIE może udawać „Sesja wygasła” ani „Nieprawidłowy kod”.

const db = createDbMock();
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => db.client }));
const state = {
  scannerFails: false,
  ownerFails: false,
  owner: { id: "b", event_id: "ev" } as { id: string; event_id: string } | null,
};
vi.mock("@/lib/attendee-session", () => ({
  getCurrentAttendee: async () => {
    if (state.scannerFails) throw new TransientDbError("attendee", "57014");
    return { id: "a", event_id: "ev" };
  },
}));
vi.mock("@/lib/contact-requests", () => ({
  getAttendeeByContactCode: async () => {
    if (state.ownerFails) throw new TransientDbError("attendee by contact code", "57014");
    return state.owner;
  },
}));
vi.mock("@/lib/gamification", () => ({ checkNetworkingQuestProgress: async () => {} }));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("next/headers", () => ({ headers: async () => new Headers({ host: "eventro.pl" }) }));
vi.mock("next/navigation", () => ({
  redirect: (url: string) => {
    throw new Error(`REDIRECT:${url}`);
  },
}));

const { connectViaCode } = await import("../actions");
const TRANSIENT = { status: "error", message: TRANSIENT_MESSAGE, retryable: true };

beforeEach(() => {
  db.reset();
  state.scannerFails = false;
  state.ownerFails = false;
  state.owner = { id: "b", event_id: "ev" };
});

describe("connectViaCode — błąd bazy", () => {
  it("błąd odczytu skanującego → chwilowy, nie „Sesja wygasła”", async () => {
    state.scannerFails = true;
    await expect(connectViaCode("expo", "CODE")).resolves.toEqual(TRANSIENT);
  });

  it("błąd odczytu właściciela kodu → chwilowy, nie „Nieprawidłowy kod”", async () => {
    state.ownerFails = true;
    await expect(connectViaCode("expo", "CODE")).resolves.toEqual(TRANSIENT);
    expect(db.writes()).toHaveLength(0);
  });

  it("brak właściciela (odczyt udany) → nadal „Nieprawidłowy kod.”", async () => {
    state.owner = null;
    await expect(connectViaCode("expo", "CODE")).resolves.toEqual({ status: "error", message: "Nieprawidłowy kod." });
  });

  it("sukces nadal przekierowuje (redirect nie jest połykany)", async () => {
    await expect(connectViaCode("expo", "CODE")).rejects.toThrow(/REDIRECT:.*contacts/);
  });
});
