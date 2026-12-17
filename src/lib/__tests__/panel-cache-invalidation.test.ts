import { beforeEach, describe, expect, it, vi } from "vitest";
import { createDbMock } from "@/lib/__tests__/helpers/db-mock";

// Panel uczestnika czyta liczbę nagród i flagę „wydarzenie ma widoczny mixer” ze wspólnego cache
// wydarzenia (public-event-cache.ts). Akcje organizatora, które je zmieniają, muszą czyścić tag
// wydarzenia — inaczej kafelek pojawi się / zniknie dopiero po TTL. Akcje, które ich nie zmieniają,
// nie czyszczą (każde czyszczenie wymusza ponowny odczyt wszystkich danych wydarzenia).

const db = createDbMock();
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => db.client }));
const own = { event: { id: "ev-1", organization_id: "org-1" } as Record<string, unknown> | null };
vi.mock("@/lib/events", () => ({ getOwnEvent: async () => own.event }));
vi.mock("@/lib/entitlements", () => ({ featureGate: async () => ({ ok: true }) }));
vi.mock("sharp", () => ({ default: vi.fn() }));
const updateTag = vi.fn();
vi.mock("next/cache", () => ({
  revalidatePath: () => {},
  updateTag: (tag: string) => updateTag(tag),
  revalidateTag: () => {},
}));

const rewards = await import("@/app/(organizer)/admin/events/[eventId]/rewards/actions");
const mixer = await import("@/app/(organizer)/admin/events/[eventId]/mixer/actions");

const TAG = "public-event:ev-1";

function rewardForm(): FormData {
  const f = new FormData();
  f.set("name", "Kubek");
  f.set("points_required", "10");
  f.set("stock", "");
  return f;
}

beforeEach(() => {
  db.reset();
  updateTag.mockClear();
  own.event = { id: "ev-1", organization_id: "org-1" };
});

describe("nagrody", () => {
  it("dodanie i usunięcie nagrody czyści cache wydarzenia (liczba nagród)", async () => {
    expect((await rewards.createReward("ev-1", { status: "idle" }, rewardForm())).status).toBe("success");
    expect(updateTag).toHaveBeenCalledWith(TAG);
    updateTag.mockClear();
    expect((await rewards.deleteReward("ev-1", "r-1")).status).toBe("success");
    expect(updateTag).toHaveBeenCalledWith(TAG);
  });

  it("edycja nagrody (liczba bez zmian) i nieudany zapis nie czyszczą", async () => {
    expect((await rewards.updateReward("ev-1", "r-1", { status: "idle" }, rewardForm())).status).toBe("success");
    db.results["rewards:insert"] = () => ({ data: null, error: { code: "57014" } });
    expect((await rewards.createReward("ev-1", { status: "idle" }, rewardForm())).status).toBe("error");
    expect(updateTag).not.toHaveBeenCalled();
  });
});

describe("mixer", () => {
  it("zmiana statusu (zablokowanie) czyści cache wydarzenia (flaga widocznego mixera)", async () => {
    db.results["mixers:select"] = () => ({ data: { status: "generated" }, error: null });
    expect((await mixer.lockMixer("ev-1", "m-1")).status).toBe("success");
    expect(updateTag).toHaveBeenCalledWith(TAG);
  });

  it("utworzenie mixera (szkic, niewidoczny dla uczestników) nie czyści", async () => {
    const f = new FormData();
    f.set("name", "Networking");
    expect((await mixer.createMixer("ev-1", { status: "idle" }, f)).status).toBe("success");
    expect(updateTag).not.toHaveBeenCalled();
  });

  it("odmowa (zły status) nie czyści", async () => {
    db.results["mixers:select"] = () => ({ data: { status: "draft" }, error: null });
    expect((await mixer.lockMixer("ev-1", "m-1")).status).toBe("error");
    expect(updateTag).not.toHaveBeenCalled();
  });
});
