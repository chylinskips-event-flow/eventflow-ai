import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  BRAND_PRIMARY,
  contrastOnWhite,
  suggestReadableColor,
  getEventThemeStyle,
  hasCustomEventColor,
  normalizeEventColorInput,
} from "@/lib/event-theme";

// Strona wydarzenia: kolor akcentu organizatora i kreator sekcji (galeria, błędy akcji).

describe("kolor akcentu wydarzenia", () => {
  it("normalizuje poprawny kolor do małych liter", () => {
    expect(normalizeEventColorInput("#FF6B5E")).toBe("#ff6b5e");
    expect(normalizeEventColorInput(" #0e766b ")).toBe("#0e766b");
  });

  it("puste pole, czarny i kolor Eventro oznaczają brak własnego motywu", () => {
    expect(normalizeEventColorInput("")).toBeNull();
    expect(normalizeEventColorInput(null)).toBeNull();
    expect(normalizeEventColorInput("#000000")).toBeNull();
    expect(normalizeEventColorInput(BRAND_PRIMARY.toUpperCase())).toBeNull();
    expect(hasCustomEventColor("#000000")).toBe(false);
    expect(hasCustomEventColor("#ff6b5e")).toBe(true);
  });

  it("odrzuca wartości, które nie są #rrggbb (nic obcego nie trafi do inline style)", () => {
    expect(normalizeEventColorInput("red")).toBeUndefined();
    expect(normalizeEventColorInput("#fff")).toBeUndefined();
    expect(normalizeEventColorInput("#ff0000;background:url(x)")).toBeUndefined();
    expect(getEventThemeStyle("#ff0000;background:url(x)")).toBeUndefined();
  });

  it("styl nadpisuje tokeny primary/accent/ring, a obramowań nie rusza", () => {
    const style = getEventThemeStyle("#0e766b") as Record<string, string>;
    expect(style["--primary"]).toBe("#0e766b");
    expect(style["--primary-foreground"]).toBe("#ffffff");
    expect(style["--ring"]).toBe("#0e766b");
    expect(style["--accent"]).toMatch(/^#[0-9a-f]{6}$/);
    expect(style).not.toHaveProperty("--border");
  });

  it("jasny kolor dostaje ciemny tekst na przyciskach", () => {
    const style = getEventThemeStyle("#ffe066") as Record<string, string>;
    expect(style["--primary-foreground"]).toBe("#0a0a0a");
  });

  it("bez własnego koloru zostaje globalny branding", () => {
    expect(getEventThemeStyle(null)).toBeUndefined();
    expect(getEventThemeStyle("#000000")).toBeUndefined();
  });
});

describe("czytelność koloru akcentu na białym tle", () => {
  it("jasny kolor dostaje ciemniejszą propozycję tego samego odcienia, czytelną na białym", () => {
    const suggestion = suggestReadableColor("#ffeb3b");
    expect(suggestion).toMatch(/^#[0-9a-f]{6}$/);
    expect(contrastOnWhite(suggestion!)).toBeGreaterThanOrEqual(4.5);
    expect(contrastOnWhite("#ffeb3b")).toBeLessThan(2);
  });

  it("czytelny kolor nie dostaje propozycji", () => {
    expect(suggestReadableColor("#0e766b")).toBeNull();
    expect(suggestReadableColor(BRAND_PRIMARY)).toBeNull();
    expect(suggestReadableColor("nie-kolor")).toBeNull();
  });
});

// ---- Akcje kreatora sekcji (atrapa klienta Supabase) ------------------------------------

const db = {
  section: null as null | { type: string; content: Record<string, unknown> },
  updates: [] as Record<string, unknown>[],
  deleted: null as null | { id: string; type: string }[],
  updateResult: [{ id: "sec1" }] as { id: string }[] | null,
  listed: [] as { name: string }[],
  removed: [] as string[][],
};

vi.mock("@/lib/events", () => ({
  getOwnEvent: async () => ({ id: "ev1", organization_id: "org" }),
}));
vi.mock("@/lib/entitlements", () => ({ featureGate: async () => ({ ok: true }) }));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("sharp", () => ({ default: () => ({}) }));
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    from: () => {
      let op: "select" | "update" | "delete" = "select";
      const b: Record<string, unknown> = {};
      b.select = () => b;
      b.eq = () => b;
      b.not = () => b;
      b.order = () => b;
      b.update = (v: Record<string, unknown>) => {
        op = "update";
        db.updates.push(v);
        return b;
      };
      b.delete = () => {
        op = "delete";
        return b;
      };
      b.maybeSingle = async () => ({ data: db.section, error: null });
      b.then = (done: (v: unknown) => unknown) =>
        Promise.resolve(
          op === "delete"
            ? { data: db.deleted, error: null }
            : { data: db.updateResult, error: null },
        ).then(done);
      return b;
    },
    storage: {
      from: () => ({
        list: async () => ({ data: db.listed, error: null }),
        remove: async (paths: string[]) => (db.removed.push(paths), { error: null }),
      }),
    },
  }),
}));

const actions = await import("@/app/(organizer)/admin/events/[eventId]/content/event-sections-actions");

beforeEach(() => {
  db.section = null;
  db.updates = [];
  db.deleted = null;
  db.updateResult = [{ id: "sec1" }];
  db.listed = [];
  db.removed = [];
});

describe("galeria w kreatorze sekcji", () => {
  it("zapis nagłówka nie nadpisuje zdjęć wgranych po otwarciu okna", async () => {
    db.section = {
      type: "galeria",
      content: { heading: "Stary", images: [{ storage_path: "ev1/sec1/1.webp" }, { storage_path: "ev1/sec1/2.webp" }] },
    };
    // Okno wysyła migawkę z chwili otwarcia: bez drugiego zdjęcia.
    const res = await actions.updateEventSectionContent("ev1", "sec1", {
      heading: "Nowy",
      images: [{ storage_path: "ev1/sec1/1.webp" }],
    });
    expect(res.ok).toBe(true);
    const saved = db.updates[0].content as Record<string, unknown>;
    expect(saved.heading).toBe("Nowy");
    expect(saved.images).toEqual([{ storage_path: "ev1/sec1/1.webp" }, { storage_path: "ev1/sec1/2.webp" }]);
  });

  it("usunięcie sekcji galerii sprząta jej pliki w Storage", async () => {
    db.deleted = [{ id: "sec1", type: "galeria" }];
    db.listed = [{ name: "1.webp" }, { name: "2.webp" }];
    const res = await actions.deleteEventSection("ev1", "sec1");
    expect(res.ok).toBe(true);
    expect(db.removed).toEqual([["ev1/sec1/1.webp", "ev1/sec1/2.webp"]]);
  });

  it("usunięcie innej sekcji nie dotyka Storage", async () => {
    db.deleted = [{ id: "sec1", type: "faq" }];
    await actions.deleteEventSection("ev1", "sec1");
    expect(db.removed).toEqual([]);
  });
});

describe("błędy akcji kreatora trafiają do panelu", () => {
  it("przełącznik zwraca błąd, gdy nic nie zostało zapisane", async () => {
    db.updateResult = [];
    const res = await actions.toggleEventSection("ev1", "obca", false);
    expect(res.ok).toBe(false);
    expect(res.error).toBeTruthy();
  });

  it("usunięcie nieistniejącej sekcji zwraca błąd", async () => {
    db.deleted = [];
    const res = await actions.deleteEventSection("ev1", "brak");
    expect(res.ok).toBe(false);
  });
});
