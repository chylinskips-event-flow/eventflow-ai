import { beforeEach, describe, expect, it, vi } from "vitest";

// Cache publicznych danych wydarzenia: adres → id → wiersz, świeży odczyt przy niezgodności adresu,
// błędy nie trafiają do cache (wraca zwykły odczyt), czyszczenie tagów po edycji.

const db = {
  events: [] as Record<string, unknown>[],
  orgs: [] as Record<string, unknown>[],
  fail: new Set<string>(),
  calls: [] as string[],
};

vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    from: (table: string) => {
      const filters: [string, unknown][] = [];
      const b = {
        select: () => b,
        eq: (col: string, val: unknown) => (filters.push([col, val]), b),
        is: (col: string, val: unknown) => (filters.push([col, val]), b),
        order: () => b,
        maybeSingle: async () => {
          db.calls.push(`${table}:${filters.map(([c, v]) => `${c}=${v}`).join(",")}`);
          if (db.fail.has(table)) return { data: null, error: { code: "57014" } };
          const rows = table === "events" ? db.events : table === "organizations" ? db.orgs : [];
          const row = rows.find((r) => filters.every(([c, v]) => (r[c] ?? null) === v)) ?? null;
          return { data: row, error: null };
        },
        then: (resolve: (v: unknown) => void) => {
          db.calls.push(`${table}:list`);
          resolve(db.fail.has(table) ? { data: null, error: { code: "57014" } } : { data: [{ id: "s1", event_id: "e1" }], error: null });
        },
      };
      return b;
    },
  }),
}));

// unstable_cache: prosta pamięć po kluczu (bez wyjątków w pamięci — jak w Next).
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
  mapSessionRows: (d: unknown) => d ?? [],
  getEventSessionsForParticipant: vi.fn(async () => [{ id: "fallback" }]),
  getEventSessionById: vi.fn(async (_e: string, id: string) => (id === "nowa" ? { id: "nowa" } : null)),
}));
vi.mock("@/lib/speakers", () => ({ getEventSpeakersForParticipant: vi.fn(async () => []) }));
vi.mock("@/lib/partners", () => ({ getEventPartnersForParticipant: vi.fn(async () => []) }));
vi.mock("@/lib/event-sections", () => ({ getEventSections: vi.fn(async () => []) }));
vi.mock("@/lib/event-content", () => ({ getEventContentSectionsForPreview: vi.fn(async () => []) }));
vi.mock("@/lib/tickets", () => ({ eventUsesTickets: vi.fn(async () => false) }));
vi.mock("@/lib/custom-domain", () => ({ getActiveCustomDomain: vi.fn(async () => null) }));
const ent = (wl: boolean, tp: boolean) => ({ features: { white_label: wl, tickets_paid: tp } });
vi.mock("@/lib/entitlements", () => ({ getEntitlements: vi.fn(), readEntitlementsStrict: vi.fn() }));
vi.mock("@/lib/platform-branding", () => ({ getPlatformBrandingSetting: vi.fn() }));

const mod = await import("@/lib/public-event-cache");
const tags = await import("@/lib/public-event-tags");
const nextCache = await import("next/cache");
const entitlements = await import("@/lib/entitlements");
const branding = await import("@/lib/platform-branding");

beforeEach(() => {
  db.events = [{ id: "e1", slug: "konf", deleted_at: null, organization_id: "o1", name: "Konf" }];
  db.orgs = [{ id: "o1", hide_platform_branding: true }];
  db.fail.clear();
  db.calls = [];
  store.clear();
  cacheOpts.length = 0;
  vi.clearAllMocks();
});

describe("getPublicEventBySlug", () => {
  it("adres → id (bez tagu) i wiersz po id z tagiem wydarzenia; drugi odczyt z cache", async () => {
    expect((await mod.getPublicEventBySlug("konf"))?.id).toBe("e1");
    expect(cacheOpts.find((o) => o.key.startsWith("public-event-id"))?.tags).toBeUndefined();
    expect(cacheOpts.find((o) => o.key.startsWith("public-event-row"))?.tags).toEqual(["public-event:e1"]);
    const before = db.calls.length;
    expect((await mod.getPublicEventBySlug("konf"))?.id).toBe("e1");
    expect(db.calls.length).toBe(before);
  });

  it("nie ma wydarzenia → null, a brak nie zostaje w cache", async () => {
    expect(await mod.getPublicEventBySlug("nowe")).toBeNull();
    db.events.push({ id: "e2", slug: "nowe", deleted_at: null });
    expect((await mod.getPublicEventBySlug("nowe"))?.id).toBe("e2");
  });

  it("zmiana adresu: stary wpis prowadzi do wiersza z nowym adresem → świeży odczyt (null)", async () => {
    await mod.getPublicEventBySlug("konf");
    // zmiana adresu + czyszczenie tagu wydarzenia (w teście: usunięcie wiersza z pamięci)
    db.events[0].slug = "konf-2027";
    for (const k of [...store.keys()]) if (k.startsWith("public-event-row")) store.delete(k);
    expect(await mod.getPublicEventBySlug("konf")).toBeNull();
    expect((await mod.getPublicEventBySlug("konf-2027"))?.id).toBe("e1");
  });

  it("usunięte wydarzenie (deleted_at w wierszu z cache) → świeży odczyt", async () => {
    store.set("public-event-id-v1|konf", "e1");
    store.set("public-event-row-v1|e1", { ...db.events[0], deleted_at: "2026-12-01" });
    db.events[0].deleted_at = "2026-12-01";
    expect(await mod.getPublicEventBySlug("konf")).toBeNull();
  });

  it("błąd bazy nie trafia do cache; świeży odczyt też zawiódł → TransientDbError (nie fałszywe 404)", async () => {
    db.fail.add("events");
    await expect(mod.getPublicEventBySlug("konf")).rejects.toThrow(/event by slug read failed/);
    expect(store.size).toBe(0);
    db.fail.clear();
    expect((await mod.getPublicEventBySlug("konf"))?.id).toBe("e1");
  });
});

describe("getPublicEventBySlug: zapamiętane id już nie istnieje", () => {
  it("wiersz po id zniknął → świeży odczyt po adresie (nowe wydarzenie pod tym adresem)", async () => {
    store.set("public-event-id-v1|konf", "stare-id");
    expect((await mod.getPublicEventBySlug("konf"))?.id).toBe("e1");
  });
});

describe("getPublicOrgFlags", () => {
  it("odczyt ścisły do cache z tagiem organizacji", async () => {
    vi.mocked(entitlements.readEntitlementsStrict).mockResolvedValue(ent(true, false) as never);
    expect(await mod.getPublicOrgFlags("o1")).toEqual({ hidePlatformBranding: true, ticketsPaid: false });
    expect(cacheOpts.find((o) => o.key.startsWith("public-org-flags"))?.tags).toEqual(["public-org:o1"]);
  });

  it("błąd odczytu nie trafia do cache — wartości awaryjne tylko dla tego żądania", async () => {
    vi.mocked(entitlements.readEntitlementsStrict).mockRejectedValue(new Error("down"));
    vi.mocked(entitlements.getEntitlements).mockResolvedValue(ent(true, true) as never);
    vi.mocked(branding.getPlatformBrandingSetting).mockResolvedValue(false);
    expect(await mod.getPublicOrgFlags("o1")).toEqual({ hidePlatformBranding: false, ticketsPaid: true });
    expect([...store.keys()].some((k) => k.startsWith("public-org-flags"))).toBe(false);
  });

  it("błąd odczytu organizacji też rzuca (bez zapisu do cache)", async () => {
    vi.mocked(entitlements.readEntitlementsStrict).mockResolvedValue(ent(true, false) as never);
    vi.mocked(entitlements.getEntitlements).mockResolvedValue(ent(true, false) as never);
    vi.mocked(branding.getPlatformBrandingSetting).mockResolvedValue(false);
    db.fail.add("organizations");
    expect(await mod.getPublicOrgFlags("o1")).toEqual({ hidePlatformBranding: false, ticketsPaid: false });
    expect([...store.keys()].some((k) => k.startsWith("public-org-flags"))).toBe(false);
  });
});

describe("dane wydarzenia po id", () => {
  it("odczyt z tagiem wydarzenia", async () => {
    await mod.getPublicSessions("e1");
    expect(cacheOpts.find((o) => o.key.startsWith("public-sessions"))).toMatchObject({
      tags: ["public-event:e1"],
      revalidate: mod.PUBLIC_EVENT_TTL_S,
    });
  });

  it("błąd odczytu → dotychczasowa funkcja (bez zapisu do cache)", async () => {
    db.fail.add("sessions");
    expect(await mod.getPublicSessions("e1")).toEqual([{ id: "fallback" }]);
    expect([...store.keys()].some((k) => k.startsWith("public-sessions"))).toBe(false);
  });

  it("getPublicSessionById szuka w liście z cache", async () => {
    expect((await mod.getPublicSessionById("e1", "s1"))?.id).toBe("s1");
    expect(await mod.getPublicSessionById("e1", "inna")).toBeNull();
    // spoza listy w cache (dodana przed chwilą) — świeży odczyt
    expect((await mod.getPublicSessionById("e1", "nowa"))?.id).toBe("nowa");
  });
});

describe("czyszczenie po edycji", () => {
  it("w akcji: updateTag", () => {
    tags.invalidatePublicEvent("e1");
    tags.invalidatePublicOrg("o1");
    expect(nextCache.updateTag).toHaveBeenCalledWith("public-event:e1");
    expect(nextCache.updateTag).toHaveBeenCalledWith("public-org:o1");
  });

  it("poza akcją (webhook): revalidateTag z natychmiastowym wygaśnięciem; błąd nie przerywa zapisu", () => {
    vi.mocked(nextCache.updateTag).mockImplementationOnce(() => {
      throw new Error("not in action");
    });
    tags.invalidatePublicOrg("o1");
    expect(nextCache.revalidateTag).toHaveBeenCalledWith("public-org:o1", { expire: 0 });

    vi.mocked(nextCache.updateTag).mockImplementationOnce(() => {
      throw new Error("x");
    });
    vi.mocked(nextCache.revalidateTag).mockImplementationOnce(() => {
      throw new Error("y");
    });
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    expect(() => tags.invalidatePublicEvent("e1")).not.toThrow();
    err.mockRestore();
  });
});
