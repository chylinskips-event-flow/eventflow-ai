import { beforeEach, describe, expect, it, vi } from "vitest";

// Cache publicznych danych wydarzenia: adres → id → wiersz, świeży odczyt przy niezgodności adresu,
// błędy nie trafiają do cache (wraca zwykły odczyt), czyszczenie tagów po edycji.

const db = {
  events: [] as Record<string, unknown>[],
  orgs: [] as Record<string, unknown>[],
  /** Wiersze zwracane przez maybeSingle dla innych tabel. */
  rows: {} as Record<string, Record<string, unknown>[]>,
  /** Listy zwracane przez await zapytania (domyślnie jedna sesja). */
  lists: {} as Record<string, unknown[]>,
  counts: {} as Record<string, number>,
  selects: [] as string[],
  fail: new Set<string>(),
  calls: [] as string[],
};

vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    from: (table: string) => {
      const filters: [string, unknown][] = [];
      let head = false;
      const b = {
        select: (cols?: string, opts?: { head?: boolean }) => {
          db.selects.push(`${table}:${cols ?? ""}`);
          head = opts?.head === true;
          return b;
        },
        eq: (col: string, val: unknown) => (filters.push([col, val]), b),
        is: (col: string, val: unknown) => (filters.push([col, val]), b),
        in: (col: string, val: unknown[]) => (filters.push([col, val.join("|")]), b),
        order: () => b,
        limit: () => b,
        maybeSingle: async () => {
          db.calls.push(`${table}:${filters.map(([c, v]) => `${c}=${v}`).join(",")}`);
          if (db.fail.has(table)) return { data: null, error: { code: "57014" } };
          const rows = table === "events" ? db.events : table === "organizations" ? db.orgs : (db.rows[table] ?? []);
          const row = rows.find((r) => filters.every(([c, v]) => (r[c] ?? null) === v)) ?? null;
          return { data: row, error: null };
        },
        then: (resolve: (v: unknown) => void) => {
          db.calls.push(`${table}:list:${filters.map(([c, v]) => `${c}=${v}`).join(",")}`);
          if (db.fail.has(table)) return resolve({ data: null, error: { code: "57014" } });
          if (head) return resolve({ data: null, count: db.counts[table] ?? 0, error: null });
          resolve({ data: db.lists[table] ?? [{ id: "s1", event_id: "e1" }], error: null });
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
  PUBLIC_SESSION_SELECT: "public-session-select",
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
const ent = (wl: boolean, tp: boolean, photos = true) => ({
  features: { white_label: wl, tickets_paid: tp, event_photos: photos },
});
const mixer = { hasActive: vi.fn<(attendeeId: string) => Promise<boolean>>(async () => true) };
vi.mock("@/lib/mixer/participant", () => ({
  VISIBLE_MIXER_STATUSES: ["generated", "locked", "running", "finished"],
  hasActiveMixerForAttendee: (id: string) => mixer.hasActive(id),
}));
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
  db.rows = {};
  db.lists = {};
  db.counts = {};
  db.selects = [];
  db.fail.clear();
  db.calls = [];
  store.clear();
  cacheOpts.length = 0;
  vi.clearAllMocks();
  vi.restoreAllMocks();
  mod.resetPublicEventMemoForTests();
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
    expect(await mod.getPublicOrgFlags("o1")).toEqual({ hidePlatformBranding: true, ticketsPaid: false, eventPhotos: true });
    expect(cacheOpts.find((o) => o.key.startsWith("public-org-flags"))?.tags).toEqual(["public-org:o1"]);
    // v2: nowy kształt (eventPhotos) — stare wpisy bez pola nie są czytane.
    expect(cacheOpts.find((o) => o.key.startsWith("public-org-flags"))?.key).toBe("public-org-flags-v2|o1");
  });

  it("błąd odczytu nie trafia do cache — wartości awaryjne tylko dla tego żądania", async () => {
    vi.mocked(entitlements.readEntitlementsStrict).mockRejectedValue(new Error("down"));
    vi.mocked(entitlements.getEntitlements).mockResolvedValue(ent(true, true) as never);
    vi.mocked(branding.getPlatformBrandingSetting).mockResolvedValue(false);
    expect(await mod.getPublicOrgFlags("o1")).toEqual({ hidePlatformBranding: false, ticketsPaid: true, eventPhotos: true });
    expect([...store.keys()].some((k) => k.startsWith("public-org-flags"))).toBe(false);
  });

  it("błąd odczytu organizacji też rzuca (bez zapisu do cache)", async () => {
    vi.mocked(entitlements.readEntitlementsStrict).mockResolvedValue(ent(true, false) as never);
    vi.mocked(entitlements.getEntitlements).mockResolvedValue(ent(true, false) as never);
    vi.mocked(branding.getPlatformBrandingSetting).mockResolvedValue(false);
    db.fail.add("organizations");
    expect(await mod.getPublicOrgFlags("o1")).toEqual({ hidePlatformBranding: false, ticketsPaid: false, eventPhotos: true });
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

describe("getPublicEventBySlug: adres → id w pamięci instancji (10 s)", () => {
  const idReads = () => cacheOpts.filter((o) => o.key.startsWith("public-event-id")).length;

  it("drugie wyświetlenie w ciągu 10 s nie czyta adres → id z Data Cache; po 10 s znowu czyta", async () => {
    const now = vi.spyOn(Date, "now").mockReturnValue(1_000_000);
    await mod.getPublicEventBySlug("konf");
    await mod.getPublicEventBySlug("konf");
    expect(idReads()).toBe(1);
    // Wiersz NIE jest w pamięci procesu — każdy odczyt idzie do Data Cache (tag wydarzenia działa od razu).
    expect(cacheOpts.filter((o) => o.key.startsWith("public-event-row")).length).toBe(2);
    now.mockReturnValue(1_000_000 + 10_001);
    await mod.getPublicEventBySlug("konf");
    expect(idReads()).toBe(2);
  });

  it("zmiana adresu: id z pamięci prowadzi do wiersza z innym adresem → świeży odczyt i wpis wypada z pamięci", async () => {
    await mod.getPublicEventBySlug("konf");
    db.events[0].slug = "konf-2027";
    for (const k of [...store.keys()]) if (k.startsWith("public-event-row")) store.delete(k);
    expect(await mod.getPublicEventBySlug("konf")).toBeNull();
    // Wpis usunięty z pamięci: kolejny odczyt znów pyta o adres → id.
    const before = idReads();
    await mod.getPublicEventBySlug("konf");
    expect(idReads()).toBe(before + 1);
  });

  it("brak wydarzenia nie trafia do pamięci", async () => {
    expect(await mod.getPublicEventBySlug("nowe")).toBeNull();
    db.events.push({ id: "e2", slug: "nowe", deleted_at: null });
    expect((await mod.getPublicEventBySlug("nowe"))?.id).toBe("e2");
  });
});

describe("sesje w cache: prelegent bez bio", () => {
  it("odczyt PUBLIC_SESSION_SELECT pod kluczem v2", async () => {
    await mod.getPublicSessions("e1");
    expect(db.selects).toContain("sessions:public-session-select");
    expect(cacheOpts.find((o) => o.key.startsWith("public-sessions"))?.key).toBe("public-sessions-v2|e1");
  });
});

describe("liczniki i flagi panelu uczestnika", () => {
  it("liczba nagród: count w bazie, w cache z tagiem wydarzenia", async () => {
    db.counts.rewards = 3;
    expect(await mod.getPublicRewardCount("e1")).toBe(3);
    expect(cacheOpts.find((o) => o.key.startsWith("public-rewards-count"))).toMatchObject({
      tags: ["public-event:e1"],
      revalidate: mod.PUBLIC_EVENT_TTL_S,
    });
  });

  it("liczba nagród: błąd odczytu → 0 tylko dla tego żądania (jak dotąd: bez kafelka), bez zapisu do cache", async () => {
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    db.fail.add("rewards");
    expect(await mod.getPublicRewardCount("e1")).toBe(0);
    expect([...store.keys()].some((k) => k.startsWith("public-rewards-count"))).toBe(false);
    expect(err.mock.calls.flat().join(" ")).toContain("57014");
  });

  it("flagi: mixer tylko w statusach widocznych dla uczestnika; wejścia po wydarzeniu", async () => {
    db.lists.mixers = [{ id: "m1" }];
    db.lists.event_access_levels = [];
    expect(await mod.getPublicEventFlags("e1")).toEqual({ hasVisibleMixer: true, hasAccessLevels: false });
    expect(db.calls).toContain("mixers:list:event_id=e1,status=generated|locked|running|finished");
    expect(db.calls).toContain("event_access_levels:list:event_id=e1");
    expect(cacheOpts.find((o) => o.key.startsWith("public-event-flags"))).toMatchObject({
      tags: ["public-event:e1"],
      revalidate: mod.PUBLIC_EVENT_TTL_S,
    });
  });

  it("flagi: błąd odczytu → bez skrótu (true), nic nie trafia do cache", async () => {
    db.fail.add("mixers");
    expect(await mod.getPublicEventFlags("e1")).toEqual({ hasVisibleMixer: true, hasAccessLevels: true });
    expect([...store.keys()].some((k) => k.startsWith("public-event-flags"))).toBe(false);
  });

  it("mixer uczestnika: wydarzenie bez widocznego mixera → bez zapytania per uczestnik", async () => {
    db.lists.mixers = [];
    db.lists.event_access_levels = [];
    expect(await mod.attendeeHasVisibleMixer("e1", "a1")).toBe(false);
    expect(mixer.hasActive).not.toHaveBeenCalled();
  });

  it("mixer uczestnika: wydarzenie z mixerem → decyduje zapytanie per uczestnik", async () => {
    db.lists.mixers = [{ id: "m1" }];
    db.lists.event_access_levels = [];
    mixer.hasActive.mockResolvedValueOnce(false);
    expect(await mod.attendeeHasVisibleMixer("e1", "a1")).toBe(false);
    expect(mixer.hasActive).toHaveBeenCalledWith("a1");
    expect(await mod.attendeeHasVisibleMixer("e1", "a1")).toBe(true);
  });

  it("mixer, który stał się widoczny poza akcją, pokazuje się po wygaśnięciu wpisu (TTL)", async () => {
    db.lists.mixers = [];
    db.lists.event_access_levels = [];
    expect(await mod.attendeeHasVisibleMixer("e1", "a1")).toBe(false);
    db.lists.mixers = [{ id: "m1" }];
    // Wpis wygasł (revalidate: PUBLIC_EVENT_TTL_S) albo tag wyczyszczony — w teście: usunięcie z pamięci.
    for (const k of [...store.keys()]) if (k.startsWith("public-event-flags")) store.delete(k);
    expect(await mod.attendeeHasVisibleMixer("e1", "a1")).toBe(true);
  });

  it("ustawienia galerii: wiersz albo null, w cache z tagiem wydarzenia", async () => {
    db.rows.event_gallery_settings = [{ event_id: "e1", enabled: true, published_at: "2026-12-01" }];
    expect(await mod.getPublicGallerySettings("e1")).toMatchObject({ enabled: true, published_at: "2026-12-01" });
    expect(cacheOpts.find((o) => o.key.startsWith("public-gallery-settings"))?.tags).toEqual(["public-event:e1"]);
    expect(await mod.getPublicGallerySettings("e2")).toBeNull();
  });

  it("ustawienia galerii: błąd bazy → TransientDbError (≠ „galeria wyłączona”), bez zapisu do cache", async () => {
    db.fail.add("event_gallery_settings");
    await expect(mod.getPublicGallerySettings("e1")).rejects.toMatchObject({ name: "TransientDbError" });
    expect([...store.keys()].some((k) => k.startsWith("public-gallery-settings"))).toBe(false);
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
