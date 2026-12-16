import { beforeEach, describe, expect, it, vi } from "vitest";
import { createPostgrestFake, uuid } from "./helpers/postgrest-fake";

// Luka 13: listy wyboru organizatora (nagrody, Business Mixer) i akcje Mixera przy ponad 1000 wierszy.
// Atrapa bazy ucina każdy select do 1000 wierszy, jak PostgREST z max_rows = 1000.

const fake = createPostgrestFake();
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => fake.client }));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("next/navigation", () => ({
  notFound: () => {
    throw new Error("NOT_FOUND");
  },
}));
const EVENT = "event-a";
const MIXER = "mixer-1";
vi.mock("@/lib/events", () => ({
  getOwnEvent: async () => ({ id: EVENT, organization_id: "org-1", gamification_enabled: true }),
}));
vi.mock("@/lib/entitlements", () => ({ featureGate: async () => ({ ok: true }) }));

// Komponenty klienckie: test sprawdza tylko propsy, które dostają od strony.
vi.mock("@/app/(organizer)/admin/events/[eventId]/rewards/reward-form-dialog", () => ({ RewardFormDialog: () => null }));
vi.mock("@/app/(organizer)/admin/events/[eventId]/rewards/reward-card", () => ({ RewardCard: () => null }));
vi.mock("@/app/(organizer)/admin/events/[eventId]/rewards/redeem-section", () => ({
  RedeemSection: function RedeemSection() {
    return null;
  },
}));
vi.mock("@/app/(organizer)/admin/events/[eventId]/mixer/[mixerId]/mixer-detail", () => ({ MixerDetail: () => null }));
vi.mock("@/lib/mixer/getters", () => ({
  getMixer: async () => ({ id: MIXER, event_id: EVENT, status: "draft" }),
  getMixerParticipants: async () => [],
  getMixerPlan: async () => [],
  getMixerRounds: async () => [],
}));

const { default: RewardsPage } = await import("@/app/(organizer)/admin/events/[eventId]/rewards/page");
const { default: MixerDetailPage } = await import("@/app/(organizer)/admin/events/[eventId]/mixer/[mixerId]/page");
const mixerActions = await import("@/app/(organizer)/admin/events/[eventId]/mixer/actions");

type El = { type: unknown; props: Record<string, unknown> & { children?: unknown } };

function findAll(node: unknown, pred: (el: El) => boolean, out: El[] = []): El[] {
  if (Array.isArray(node)) node.forEach((n) => findAll(n, pred, out));
  else if (node && typeof node === "object" && "props" in node) {
    const el = node as El;
    if (pred(el)) out.push(el);
    findAll(el.props.children, pred, out);
  }
  return out;
}

const attendee = (i: number) => ({
  id: uuid(i),
  event_id: EVENT,
  first_name: `Imię${i}`,
  last_name: `Nazwisko${String(5000 - i).padStart(5, "0")}`,
  company: null,
  points: 10,
  status: "approved",
});

beforeEach(() => fake.reset());

describe("nagrody", () => {
  it("lista do wydania i licznik „Wydane nagrody” obejmują wszystkich ponad 1000", async () => {
    fake.tables.rewards = [
      { id: "r-1", event_id: EVENT, name: "Kubek", points_required: 5, stock: null },
      { id: "r-2", event_id: EVENT, name: "Torba", points_required: 50, stock: null },
    ];
    fake.tables.attendees = Array.from({ length: 1500 }, (_, i) => attendee(i));
    fake.tables.reward_redemptions = [
      ...Array.from({ length: 1200 }, (_, i) => ({ reward_id: "r-1", attendee_id: uuid(i) })),
      ...Array.from({ length: 30 }, (_, i) => ({ reward_id: "r-2", attendee_id: uuid(i) })),
    ];
    const tree = await RewardsPage({ params: Promise.resolve({ eventId: EVENT }) });

    const [section] = findAll(tree, (el) => "existingRedemptions" in el.props);
    expect((section.props.attendees as unknown[]).length).toBe(1500);
    expect((section.props.existingRedemptions as unknown[]).length).toBe(1230);
    const [issued] = findAll(tree, (el) => el.props.label === "Wydane nagrody");
    expect(issued.props.value).toBe(1230);
    // Alfabetycznie: najwyższy numer ma najniższe nazwisko.
    expect((section.props.attendees as { id: string }[])[0].id).toBe(uuid(1499));
  });
});

describe("Business Mixer", () => {
  it("„Dodaj z listy” pokazuje wszystkich zatwierdzonych ponad 1000", async () => {
    fake.tables.attendees = Array.from({ length: 1500 }, (_, i) => attendee(i));
    const tree = (await MixerDetailPage({
      params: Promise.resolve({ eventId: EVENT, mixerId: MIXER }),
      searchParams: Promise.resolve({}),
    })) as unknown as El;
    expect((tree.props.allAttendees as unknown[]).length).toBe(1500);
  });

  it("dodanie wielu osób naraz: id paczkami po 200, wszyscy dodani", async () => {
    fake.tables.mixers = [{ id: MIXER, event_id: EVENT, status: "draft" }];
    fake.tables.attendees = Array.from({ length: 450 }, (_, i) => attendee(i));
    const ids = fake.tables.attendees.map((a) => a.id as string);
    const result = await mixerActions.addParticipants(MIXER, EVENT, ids);
    expect(result).toMatchObject({ status: "success", message: "Dodano 450 uczestników." });
    expect(fake.tables.mixer_participants).toHaveLength(450);
    const reads = fake.calls.filter((c) => c.table === "attendees" && c.op === "select");
    expect(reads).toHaveLength(3);
    for (const r of reads) expect((r.filters.find(([op]) => op === "in")![2] as string[]).length).toBeLessThanOrEqual(200);
  });

  it("generowanie planu sadza wszystkich ponad 1000 aktywnych", async () => {
    fake.tables.mixers = [
      { id: MIXER, event_id: EVENT, status: "draft", seed: 7, rounds_count: 1, table_count: 110, seat_min: 8, seat_max: 12 },
    ];
    fake.tables.mixer_participants = Array.from({ length: 1100 }, (_, i) => ({
      id: uuid(i, "f"),
      mixer_id: MIXER,
      status: "active",
    }));
    expect(await mixerActions.generatePlan(MIXER, EVENT)).toMatchObject({ status: "success" });
    const seated = new Set(fake.tables.mixer_assignments.map((a) => a.participant_id));
    expect(seated.size).toBe(1100);
  });

  it("przeliczenie pozostałych rund czyta całą historię przydziałów (ponad 1000 wierszy)", async () => {
    const people = 240;
    const done = 5;
    fake.tables.mixers = [
      { id: MIXER, event_id: EVENT, status: "running", seed: 3, rounds_count: 6, table_count: 30, seat_min: 6, seat_max: 10 },
    ];
    fake.tables.mixer_rounds = Array.from({ length: 6 }, (_, i) => ({
      mixer_id: MIXER,
      round_number: i + 1,
      status: i < done ? "done" : "pending",
    }));
    fake.tables.mixer_participants = Array.from({ length: people }, (_, i) => ({
      id: uuid(i, "f"),
      mixer_id: MIXER,
      status: "active",
    }));
    let n = 0;
    fake.tables.mixer_assignments = Array.from({ length: done }, (_, r) =>
      Array.from({ length: people }, (_, i) => ({
        id: uuid(n++, "9"),
        mixer_id: MIXER,
        round_number: r + 1,
        table_number: ((i + r * 7) % 30) + 1,
        participant_id: uuid(i, "f"),
      })),
    ).flat();

    const result = await mixerActions.recomputeRemaining(EVENT, MIXER);
    expect(result).toMatchObject({ status: "success" });
    const history = fake.calls.filter((c) => c.table === "mixer_assignments" && c.op === "select");
    expect(history.length).toBe(2);
    expect(history[1].filters.some(([op]) => op === "gt")).toBe(true);
    expect(fake.tables.mixer_assignments.filter((a) => a.round_number === 6)).toHaveLength(people);
    expect(fake.tables.mixer_assignments.filter((a) => (a.round_number as number) <= done)).toHaveLength(1200);
  });

  it("błąd odczytu historii przerywa przeliczenie przed usunięciem przydziałów", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    fake.tables.mixers = [
      { id: MIXER, event_id: EVENT, status: "running", seed: 3, rounds_count: 2, table_count: 2, seat_min: 2, seat_max: 4 },
    ];
    fake.tables.mixer_rounds = [
      { mixer_id: MIXER, round_number: 1, status: "done" },
      { mixer_id: MIXER, round_number: 2, status: "pending" },
    ];
    fake.tables.mixer_participants = Array.from({ length: 6 }, (_, i) => ({ id: uuid(i, "f"), mixer_id: MIXER, status: "active" }));
    fake.tables.mixer_assignments = [];
    fake.failOn.add("mixer_assignments");
    expect(await mixerActions.recomputeRemaining(EVENT, MIXER)).toMatchObject({ status: "error" });
    expect(fake.calls.filter((c) => c.op === "delete")).toHaveLength(0);
    vi.restoreAllMocks();
  });
});
