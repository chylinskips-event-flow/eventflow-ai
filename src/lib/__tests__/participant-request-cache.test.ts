import { beforeEach, describe, expect, it, vi } from "vitest";
import { createDbMock } from "@/lib/__tests__/helpers/db-mock";

// Kafelki mixera i galerii: layout i strona główna wydarzenia wołają je w tym samym żądaniu.
// React cache() (tu: atrapa zapamiętująca po wartościach argumentów, jak cache w RSC dla prymitywów)
// sprawia, że baza jest pytana raz — galeria kluczowana prymitywami, nie obiektami eventu i uczestnika.

const memo = { stores: [] as Map<string, unknown>[] };
vi.mock("react", async (orig) => ({
  ...(await orig<typeof import("react")>()),
  cache: <A extends unknown[], R>(fn: (...args: A) => R) => {
    const store = new Map<string, unknown>();
    memo.stores.push(store);
    return (...args: A) => {
      // Jak React cache: obiekty po referencji — tu wystarczy odróżnić je od prymitywów.
      if (args.some((a) => a !== null && typeof a === "object")) return fn(...args);
      const key = JSON.stringify(args);
      if (!store.has(key)) store.set(key, fn(...args));
      return store.get(key) as R;
    };
  },
}));

const db = createDbMock();
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => db.client }));
vi.mock("@/lib/attendee-session", () => ({ getCurrentAttendee: async () => null }));
vi.mock("@/lib/events", () => ({ getEventBySlugForRegistration: async () => null }));
// Plan organizacji dla pozycji „Zdjęcia”: przez wspólny cache (public-event-cache.ts, getPublicOrgFlags).
const readEntitlementsStrict = vi.fn(async () => ({
  features: { event_photos: true, white_label: false, tickets_paid: false },
}));
vi.mock("@/lib/entitlements", () => ({
  readEntitlementsStrict: () => readEntitlementsStrict(),
  getEntitlements: () => readEntitlementsStrict(),
}));
// unstable_cache bez pamięci: liczymy tylko deduplikację w obrębie żądania (cache()).
vi.mock("next/cache", () => ({ unstable_cache: (fn: () => Promise<unknown>) => fn }));
vi.mock("@/lib/gallery-image", () => ({ PhotoProcessingError: class extends Error {}, processPhoto: vi.fn() }));

const { hasActiveMixerForAttendee } = await import("@/lib/mixer/participant");
const { canSeeGallery } = await import("@/lib/gallery-participant");

const EVENT = { id: "ev-1", organization_id: "org-1" };
const ATTENDEE = { id: "att-1", event_id: "ev-1", checked_in_at: "2026-12-01T10:00:00Z" };

beforeEach(() => {
  db.reset();
  readEntitlementsStrict.mockClear();
  for (const s of memo.stores) s.clear();
  db.results["event_gallery_settings:select"] = () => ({
    data: { enabled: true, watermark_enabled: false, info_text: null, published_at: "2026-12-01T12:00:00Z" },
    error: null,
  });
  db.results["mixer_participants:select"] = () => ({
    data: [
      {
        id: "p-1",
        mixer_id: "m-1",
        mixers: {
          id: "m-1", name: "M", event_id: "ev-1", status: "running", rounds_count: 1, round_minutes: 10,
          break_minutes: 0, break_after_round: null, updated_at: "x", created_at: "x",
        },
      },
    ],
    error: null,
  });
});

describe("cache() kafelków uczestnika", () => {
  it("mixer: drugie wywołanie z tym samym id nie pyta bazy", async () => {
    expect(await hasActiveMixerForAttendee("att-1")).toBe(true);
    expect(await hasActiveMixerForAttendee("att-1")).toBe(true);
    expect(db.calls.filter((c) => c.table === "mixer_participants")).toHaveLength(1);
    await hasActiveMixerForAttendee("att-2");
    expect(db.calls.filter((c) => c.table === "mixer_participants")).toHaveLength(2);
  });

  it("galeria: różne instancje tych samych obiektów (layout vs strona) → jedno zapytanie", async () => {
    expect(await canSeeGallery({ ...EVENT } as never, { ...ATTENDEE } as never)).toBe(true);
    expect(await canSeeGallery({ ...EVENT } as never, { ...ATTENDEE } as never)).toBe(true);
    expect(db.calls.filter((c) => c.table === "event_gallery_settings")).toHaveLength(1);
    expect(readEntitlementsStrict).toHaveBeenCalledTimes(1);
  });

  it("galeria: inny uczestnik (inny event, brak check-inu) liczony osobno, wynik się nie miesza", async () => {
    expect(await canSeeGallery(EVENT as never, ATTENDEE as never)).toBe(true);
    expect(await canSeeGallery(EVENT as never, { ...ATTENDEE, event_id: "ev-2" } as never)).toBe(false);
    expect(await canSeeGallery(EVENT as never, { ...ATTENDEE, checked_in_at: null } as never)).toBe(false);
    // Ustawienia galerii są per wydarzenie (wspólny cache) — jeden odczyt także dla innego uczestnika.
    expect(db.calls.filter((c) => c.table === "event_gallery_settings")).toHaveLength(1);
  });

  it("galeria: chwilowy błąd bazy → false (bez wyjątku)", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    db.results["event_gallery_settings:select"] = () => ({ data: null, error: { code: "57014" } });
    expect(await canSeeGallery(EVENT as never, ATTENDEE as never)).toBe(false);
  });
});
