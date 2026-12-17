import { beforeEach, describe, expect, it, vi } from "vitest";

// Dostępność biletów na stronie wydarzenia: krótki cache (10 s) z tagiem wydarzenia, surowe wiersze
// w cache, okno sprzedaży liczone po odczycie, błąd ścisłego odczytu → świeży odczyt (bez zapisu błędu).

type Res = { data: unknown; error: { code?: string } | null };
const db = {
  rpc: {} as Record<string, () => Res>,
  calls: [] as string[],
};
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    rpc: async (fn: string) => {
      db.calls.push(fn);
      return db.rpc[fn]?.() ?? { data: null, error: { code: "PGRST202" } };
    },
  }),
}));

// unstable_cache: pamięć po kluczu; wyjątki nie trafiają do pamięci (jak w Next).
const store = new Map<string, unknown>();
const cacheOpts: { key: string; tags?: string[]; revalidate?: number }[] = [];
vi.mock("next/cache", () => ({
  unstable_cache:
    (fn: () => Promise<unknown>, keyParts: string[], opts: { tags?: string[]; revalidate?: number }) =>
    async () => {
      const key = keyParts.join("|");
      cacheOpts.push({ key, ...opts });
      if (store.has(key)) return store.get(key);
      const value = await fn();
      store.set(key, value);
      return value;
    },
  updateTag: vi.fn(),
  revalidateTag: vi.fn(),
}));

vi.mock("@/lib/sessions", () => ({
  SESSION_SELECT: "*",
  PUBLIC_SESSION_SELECT: "*",
  mapSessionRows: (d: unknown) => d ?? [],
  getEventSessionsForParticipant: vi.fn(async () => []),
  getEventSessionById: vi.fn(async () => null),
}));
vi.mock("@/lib/speakers", () => ({ getEventSpeakersForParticipant: vi.fn(async () => []) }));
vi.mock("@/lib/partners", () => ({ getEventPartnersForParticipant: vi.fn(async () => []) }));
vi.mock("@/lib/event-sections", () => ({ getEventSections: vi.fn(async () => []) }));
vi.mock("@/lib/event-content", () => ({ getEventContentSectionsForPreview: vi.fn(async () => []) }));
vi.mock("@/lib/custom-domain", () => ({ getActiveCustomDomain: vi.fn(async () => null) }));
vi.mock("@/lib/entitlements", () => ({ getEntitlements: vi.fn(), readEntitlementsStrict: vi.fn() }));
vi.mock("@/lib/platform-branding", () => ({ getPlatformBrandingSetting: vi.fn() }));
vi.mock("@/lib/mixer/participant", () => ({
  VISIBLE_MIXER_STATUSES: ["running"],
  hasActiveMixerForAttendee: vi.fn(async () => false),
}));

const mod = await import("@/lib/public-event-cache");
const { eventTag } = await import("@/lib/public-event-tags");
const { isTransientDbError } = await import("@/lib/db-errors");

const row = (over: Record<string, unknown>) => ({
  id: "tt",
  event_id: "ev1",
  name: "Standard",
  description: null,
  price: 0,
  currency: "PLN",
  quantity_total: 10,
  quantity_sold: 0,
  sales_start: null,
  sales_end: null,
  position: 0,
  enabled: true,
  created_at: "2026-12-01T00:00:00Z",
  updated_at: "2026-12-01T00:00:00Z",
  effective_sold: 0,
  ...over,
});

beforeEach(() => {
  db.rpc = {};
  db.calls = [];
  store.clear();
  cacheOpts.length = 0;
});

describe("getPublicTicketTypesCached", () => {
  it("wpis z TTL 10 s i tagiem wydarzenia; drugi odczyt bez bazy", async () => {
    db.rpc.get_public_ticket_availability = () => ({ data: [row({ id: "a", effective_sold: 4 })], error: null });
    const first = await mod.getPublicTicketTypesCached("ev1");
    expect(first.map((t) => [t.id, t.effective_sold])).toEqual([["a", 4]]);
    expect(cacheOpts[0]).toEqual({
      key: "public-ticket-availability-v1|ev1",
      tags: [eventTag("ev1")],
      revalidate: mod.PUBLIC_TICKET_AVAILABILITY_TTL_S,
    });
    expect(mod.PUBLIC_TICKET_AVAILABILITY_TTL_S).toBe(10);

    db.rpc.get_public_ticket_availability = () => ({ data: [row({ id: "a", effective_sold: 9 })], error: null });
    const second = await mod.getPublicTicketTypesCached("ev1");
    // Zakup nie czyści cache — w oknie TTL ta sama wartość, bez odczytu z bazy.
    expect(second[0].effective_sold).toBe(4);
    expect(db.calls).toEqual(["get_public_ticket_availability"]);
  });

  it("w cache surowe wiersze (wyłączone już odfiltrowane); okno sprzedaży liczone po odczycie", async () => {
    const start = "2026-12-20T10:00:00Z";
    db.rpc.get_public_ticket_availability = () => ({
      data: [row({ id: "now" }), row({ id: "soon", sales_start: start }), row({ id: "off", enabled: false })],
      error: null,
    });
    const before = await mod.getPublicTicketTypesCached("ev1", new Date("2026-12-20T09:00:00Z"));
    expect(before.map((t) => t.id)).toEqual(["now"]);
    expect((store.get("public-ticket-availability-v1|ev1") as { id: string }[]).map((t) => t.id)).toEqual([
      "now",
      "soon",
    ]);
    const after = await mod.getPublicTicketTypesCached("ev1", new Date("2026-12-20T10:00:01Z"));
    expect(after.map((t) => t.id)).toEqual(["now", "soon"]);
    expect(db.calls).toHaveLength(1);
  });

  it("błąd ścisłego odczytu nie trafia do cache; świeży odczyt ratuje wyświetlenie", async () => {
    let n = 0;
    db.rpc.get_public_ticket_availability = () =>
      ++n === 1 ? { data: null, error: { code: "57014" } } : { data: [row({ id: "a" })], error: null };
    const types = await mod.getPublicTicketTypesCached("ev1");
    expect(types.map((t) => t.id)).toEqual(["a"]);
    expect(store.size).toBe(0);
    expect(db.calls).toEqual(["get_public_ticket_availability", "get_public_ticket_availability"]);
  });

  it("baza nie odpowiada także przy świeżym odczycie: TransientDbError (strona pokaże „Spróbuj ponownie”)", async () => {
    db.rpc.get_public_ticket_availability = () => ({ data: null, error: { code: "57014" } });
    const err = await mod.getPublicTicketTypesCached("ev1").catch((e) => e);
    expect(isTransientDbError(err)).toBe(true);
  });

  it("bez migracji: stare RPC (paid + active_pending), także w cache", async () => {
    db.rpc.get_ticket_types_with_availability = () => ({
      data: [row({ id: "a", effective_sold: undefined, paid_quantity: 10, active_pending_quantity: 0 })],
      error: null,
    });
    const types = await mod.getPublicTicketTypesCached("ev1");
    expect(db.calls).toEqual(["get_public_ticket_availability", "get_ticket_types_with_availability"]);
    expect(types[0].paid_quantity).toBe(10);
  });
});
