import { beforeEach, describe, expect, it, vi } from "vitest";

// Panel uczestnika (/e/{slug}): liczniki wspólne dla wydarzenia (partnerzy, nagrody) ze wspólnego
// cache zamiast zapytań przy każdym wyświetleniu; wejścia uczestnika tylko, gdy wydarzenie je ma;
// „moja agenda” trwającego wydarzenia pobierana razem z resztą. Widok bez zmian.

const EVENT = {
  id: "ev-1",
  slug: "konf",
  organization_id: "org-1",
  name: "Konf",
  status: "published",
  gamification_enabled: true,
  timezone: "Europe/Warsaw",
  starts_at: null,
  ends_at: null,
  location: null,
  required_attendee_fields: null,
  partners_hidden: false,
  program_hidden: false,
};
const ATTENDEE = {
  id: "att-1",
  event_id: "ev-1",
  first_name: "Ala",
  last_name: "Nowak",
  points: 0,
  check_in_token: "tok",
  contact_code: "code",
  checked_in_at: null,
};

const state = {
  event: { ...EVENT } as Record<string, unknown>,
  flags: { hasVisibleMixer: false, hasAccessLevels: false },
  partners: [] as unknown[],
  rewards: 0,
};

const cacheMocks = {
  getPublicEventBySlug: vi.fn(async () => state.event),
  getPublicEventFlags: vi.fn(async () => state.flags),
  getPublicPartners: vi.fn(async () => state.partners),
  getPublicRewardCount: vi.fn(async () => state.rewards),
  getPublicSessions: vi.fn(async () => []),
  attendeeHasVisibleMixer: vi.fn(async () => false),
};
vi.mock("@/lib/public-event-cache", () => cacheMocks);
const accessNames = vi.fn<(attendeeId: string) => Promise<string[]>>(async () => ["VIP"]);
vi.mock("@/lib/access-levels", () => ({ getAttendeeAccessNames: (id: string) => accessNames(id) }));
const agendaIds = vi.fn<(attendeeId: string) => Promise<Set<string>>>(async () => new Set<string>());
vi.mock("@/lib/agenda-items", () => ({ getAttendeeAgendaSessionIds: (id: string) => agendaIds(id) }));
vi.mock("@/lib/contact-requests", () => ({ countContactsToFollowUp: async () => 0 }));
vi.mock("@/lib/gallery-participant", () => ({ canSeeGallery: async () => false }));
vi.mock("@/lib/attendee-session", () => ({ getCurrentAttendee: async () => ATTENDEE }));
vi.mock("@/lib/events", () => ({
  getRegistrationUnavailableReason: () => null,
  isCurrentUserEventOwner: async () => false,
  DEFAULT_INTEREST_OPTIONS: [],
}));
const from = vi.fn();
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => ({ from }) }));
vi.mock("next/headers", () => ({ headers: async () => new Headers({ host: "eventro.pl" }) }));

const page = await import("../page");

/** Teksty z drzewa elementów (bez renderowania komponentów) — wystarczy do sprawdzenia kafelków. */
function texts(node: unknown, out: string[] = []): string[] {
  if (typeof node === "string" || typeof node === "number") out.push(String(node));
  else if (Array.isArray(node)) for (const n of node) texts(n, out);
  else if (node && typeof node === "object" && "props" in node) {
    const props = (node as { props: Record<string, unknown> }).props ?? {};
    texts(props.children, out);
    if (typeof props.label === "string") out.push(props.label);
  }
  return out;
}

async function render(): Promise<string> {
  const el = await page.default({ params: Promise.resolve({ slug: "konf" }), searchParams: Promise.resolve({}) });
  return texts(el).join("\n");
}

beforeEach(() => {
  state.event = { ...EVENT };
  state.flags = { hasVisibleMixer: false, hasAccessLevels: false };
  state.partners = [];
  state.rewards = 0;
  vi.clearAllMocks();
});

describe("panel uczestnika: dane wspólne z cache", () => {
  it("partnerzy i nagrody z cache wydarzenia — bez zapytań do bazy z poziomu strony", async () => {
    state.partners = [{ id: "p1" }, { id: "p2" }];
    state.rewards = 2;
    const html = await render();
    expect(html).toContain("Partnerzy");
    expect(html).toContain("Nagrody");
    expect(cacheMocks.getPublicPartners).toHaveBeenCalledWith("ev-1");
    expect(cacheMocks.getPublicRewardCount).toHaveBeenCalledWith("ev-1");
    expect(from).not.toHaveBeenCalled();
  });

  it("bez partnerów i nagród — bez kafelków", async () => {
    const html = await render();
    expect(html).not.toContain("Partnerzy");
    expect(html).not.toContain("Nagrody");
  });

  it("partnerzy ukryci do premiery i grywalizacja wyłączona — bez odczytów", async () => {
    state.event = { ...EVENT, partners_hidden: true, gamification_enabled: false };
    await render();
    expect(cacheMocks.getPublicPartners).not.toHaveBeenCalled();
    expect(cacheMocks.getPublicRewardCount).not.toHaveBeenCalled();
  });

  it("chwilowy błąd odczytu partnerów → bez kafelka (jak dotąd), strona działa", async () => {
    const { TransientDbError } = await import("@/lib/db-errors");
    cacheMocks.getPublicPartners.mockRejectedValueOnce(new TransientDbError("partners", "57014"));
    expect(await render()).not.toContain("Partnerzy");
  });
});

describe("panel uczestnika: zapytania per uczestnik tylko, gdy mają co pokazać", () => {
  it("wydarzenie bez dodatkowych wejść → bez zapytania o wejścia uczestnika", async () => {
    const html = await render();
    expect(accessNames).not.toHaveBeenCalled();
    expect(html).not.toContain("Wejście główne");
  });

  it("wydarzenie z wejściami → lista wejść uczestnika jak dotąd", async () => {
    state.flags = { hasVisibleMixer: false, hasAccessLevels: true };
    const html = await render();
    expect(accessNames).toHaveBeenCalledWith("att-1");
    expect(html).toContain("Wejście główne");
    expect(html).toContain("VIP");
  });

  it("mixer: przez attendeeHasVisibleMixer (flaga wydarzenia + uczestnik)", async () => {
    cacheMocks.attendeeHasVisibleMixer.mockResolvedValueOnce(true);
    expect(await render()).toContain("Mój mixer");
    expect(cacheMocks.attendeeHasVisibleMixer).toHaveBeenCalledWith("ev-1", "att-1");
  });
});

describe("panel uczestnika: „moja agenda”", () => {
  it("tylko trwające wydarzenie czyta agendę uczestnika", async () => {
    await render();
    expect(agendaIds).not.toHaveBeenCalled();
    state.event = { ...EVENT, status: "live" };
    await render();
    expect(agendaIds).toHaveBeenCalledWith("att-1");
    expect(cacheMocks.getPublicSessions).toHaveBeenCalledWith("ev-1");
  });

  it("błąd odczytu agendy nie jest pustą agendą — strona rzuca (ekran „Spróbuj ponownie”)", async () => {
    state.event = { ...EVENT, status: "live" };
    agendaIds.mockRejectedValueOnce(new Error("[db] agenda_items read failed: 57014"));
    await expect(render()).rejects.toThrow("agenda_items");
  });
});
