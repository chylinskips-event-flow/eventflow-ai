import { beforeEach, describe, expect, it, vi } from "vitest";

// Dostępność adresu strony wydarzenia: sprawdzenie w całej bazie (service_role) z pominięciem
// edytowanego wydarzenia, propozycja wolnego wariantu z numerem, dawne adresy (historia) zajęte
// dla innych wydarzeń, zapis historii po zmianie adresu.

const existing: { id: string; slug: string }[] = [];
const history: { event_id: string; old_slug: string }[] = [];
const historyState = { error: null as null | { code: string } };
const writes: { op: string; row?: unknown; filters?: Record<string, string> }[] = [];

vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    from: (table: string) => {
      const filters = { in: [] as string[], neq: null as string | null, eq: {} as Record<string, string> };
      let op = "select";
      let row: unknown;
      const b = {
        select: () => b,
        in: (_k: string, v: string[]) => ((filters.in = v), b),
        neq: (_k: string, v: string) => ((filters.neq = v), b),
        eq: (k: string, v: string) => ((filters.eq[k] = v), b),
        delete: () => ((op = "delete"), b),
        upsert: (r: unknown) => ((op = "upsert"), (row = r), b),
        then: (resolve: (r: unknown) => unknown) => {
          if (op !== "select") {
            writes.push({ op, row, filters: filters.eq });
            return resolve({ data: null, error: null });
          }
          if (table === "event_slug_history") {
            if (historyState.error) return resolve({ data: null, error: historyState.error });
            return resolve({
              data: history
                .filter((h) => filters.in.includes(h.old_slug) && h.event_id !== filters.neq)
                .map((h) => ({ old_slug: h.old_slug })),
              error: null,
            });
          }
          return resolve({
            data: existing.filter((e) => filters.in.includes(e.slug) && e.id !== filters.neq).map((e) => ({ slug: e.slug })),
            error: null,
          });
        },
      };
      return b;
    },
  }),
}));

const { checkEventSlug, recordEventSlugChange, suggestEventSlug, takenSlugMessage } = await import("@/lib/event-slug");

beforeEach(() => {
  existing.length = 0;
  history.length = 0;
  writes.length = 0;
  historyState.error = null;
});

describe("adres strony wydarzenia", () => {
  it("wolny adres", async () => {
    expect(await checkEventSlug("targi-lodz")).toEqual({ status: "available" });
  });

  it("zajęty u innego organizatora → propozycja z numerem", async () => {
    existing.push({ id: "e1", slug: "targi-lodz" }, { id: "e2", slug: "targi-lodz-2" });
    expect(await checkEventSlug("targi-lodz")).toEqual({ status: "taken", suggestion: "targi-lodz-3" });
  });

  it("własny adres edytowanego wydarzenia nie jest „zajęty”", async () => {
    existing.push({ id: "e1", slug: "targi-lodz" });
    expect(await checkEventSlug("targi-lodz", "e1")).toEqual({ status: "available" });
  });

  it("niepoprawny lub zarezerwowany adres → komunikat walidacji", async () => {
    expect(await checkEventSlug("Targi Łódź")).toMatchObject({ status: "invalid" });
    expect(await checkEventSlug("admin")).toMatchObject({ status: "invalid", message: expect.stringMatching(/zarezerwowany/) });
  });

  it("komunikat dla zajętego adresu", async () => {
    expect(takenSlugMessage("targi-3")).toBe("Ten adres jest zajęty. Spróbuj: targi-3");
    expect(takenSlugMessage(null)).toBe("Ten adres jest zajęty. Wybierz inny.");
    expect(await suggestEventSlug("abc")).toBe("abc-2");
  });
});

describe("dawne adresy (przekierowania)", () => {
  it("dawny adres innego wydarzenia jest zajęty, a propozycja go pomija", async () => {
    history.push({ event_id: "e1", old_slug: "targi-lodz" }, { event_id: "e1", old_slug: "targi-lodz-2" });
    expect(await checkEventSlug("targi-lodz", "e9")).toEqual({ status: "taken", suggestion: "targi-lodz-3" });
  });

  it("wydarzenie może wrócić do własnego dawnego adresu", async () => {
    history.push({ event_id: "e1", old_slug: "targi-lodz" });
    expect(await checkEventSlug("targi-lodz", "e1")).toEqual({ status: "available" });
  });

  it("brak tabeli historii (migracja nieuruchomiona) nie blokuje sprawdzenia", async () => {
    historyState.error = { code: "42P01" };
    expect(await checkEventSlug("targi-lodz")).toEqual({ status: "available" });
  });

  it("zmiana adresu zapisuje dawny adres i zwalnia nowy z historii", async () => {
    await recordEventSlugChange("e1", "stary", "nowy");
    expect(writes).toContainEqual({ op: "upsert", row: expect.objectContaining({ event_id: "e1", old_slug: "stary" }), filters: {} });
    expect(writes).toContainEqual({ op: "delete", row: undefined, filters: { old_slug: "nowy", event_id: "e1" } });
  });

  it("bez zmiany adresu nic nie zapisuje", async () => {
    await recordEventSlugChange("e1", "ten-sam", "ten-sam");
    expect(writes).toEqual([]);
  });
});

describe("adres usuniętego wydarzenia", () => {
  it("zwalnia adres: dopisek z id, poprawny format i długość", async () => {
    const { deletedEventSlug, validateSlug, SLUG_MAX_LENGTH } = await import("@/lib/slug");
    const id = "73763475-2e3f-4c4a-9eeb-ade66247f8c9";
    expect(deletedEventSlug("konferencja-2027", id)).toBe("konferencja-2027-usuniete-73763475");
    const long = deletedEventSlug("a".repeat(63), id);
    expect(long.length).toBeLessThanOrEqual(SLUG_MAX_LENGTH);
    expect(validateSlug(long)).toBeNull();
    expect(deletedEventSlug("x-".repeat(30), id)).not.toMatch(/--usuniete/);
  });
});
