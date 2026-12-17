import { beforeEach, describe, expect, it, vi } from "vitest";

// Luka 7: akcje recepcji organizatora nie przeładowują strony przy skanie, meldowaniu i cofnięciu
// (odpowiedź niosłaby całą listę uczestników); akcje linku recepcji dalej odświeżają slot linku.

const calls: string[] = [];
const own = { event: { id: "ev", organization_id: "org", slug: "expo", name: "Expo" } as null | Record<string, unknown> };
const { revalidatePath } = vi.hoisted(() => ({ revalidatePath: vi.fn() }));

vi.mock("@/lib/reception", () => ({
  checkInByQr: async () => (calls.push("qr"), { ok: true, name: "Ania", alreadyCheckedIn: false, attendeeId: "a1", checkedInAt: "t" }),
  checkInById: async () => (calls.push("id"), { ok: true, name: "Ania", alreadyCheckedIn: false, attendeeId: "a1", checkedInAt: "t" }),
  undoCheckIn: async () => void calls.push("undo"),
  getBadgeLabel: async () => ({ ok: true }),
  getReceptionPresence: async () => (calls.push("presence"), [["a1", "t"]]),
  generateReceptionToken: async () => (calls.push("gen"), "nowy"),
  revokeReceptionToken: async () => void calls.push("revoke"),
}));
vi.mock("@/lib/events", () => ({ getOwnEvent: async () => own.event }));
vi.mock("@/lib/entitlements", () => ({ featureGate: async () => ({ ok: true }) }));
vi.mock("next/cache", () => ({ revalidatePath }));

const actions = await import("@/app/(organizer)/admin/events/[eventId]/reception/actions");

beforeEach(() => {
  calls.length = 0;
  revalidatePath.mockClear();
  own.event = { id: "ev", organization_id: "org", slug: "expo", name: "Expo" };
});

describe("akcje recepcji organizatora", () => {
  it("skan, meldowanie, cofnięcie i stan obecności bez revalidatePath", async () => {
    expect(await actions.organizerCheckInByQr("ev", "ci")).toMatchObject({ ok: true, attendeeId: "a1" });
    expect(await actions.organizerCheckInById("ev", "a1")).toMatchObject({ ok: true, attendeeId: "a1" });
    await actions.organizerUndoCheckIn("ev", "a1");
    expect(await actions.organizerReceptionPresence("ev")).toEqual({ ok: true, present: [["a1", "t"]] });
    expect(calls).toEqual(["qr", "id", "undo", "presence"]);
    expect(revalidatePath).not.toHaveBeenCalled();
  });

  it("bez dostępu do wydarzenia: wyjątek i brak zapisu", async () => {
    own.event = null;
    await expect(actions.organizerCheckInByQr("ev", "ci")).rejects.toThrow("Brak dostępu");
    await expect(actions.organizerReceptionPresence("ev")).rejects.toThrow("Brak dostępu");
    expect(calls).toEqual([]);
  });

  it("akcje linku recepcji nadal odświeżają stronę", async () => {
    await actions.organizerGenerateReceptionToken("ev");
    await actions.organizerRevokeReceptionToken("ev");
    expect(revalidatePath).toHaveBeenCalledTimes(2);
  });
});
