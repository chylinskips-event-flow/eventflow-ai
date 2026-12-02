import { describe, expect, it } from "vitest";
import { eventTimingLabel } from "@/lib/event-timing";

const ev = (over: Partial<{ status: string; starts_at: string | null; timezone: string | null }>) => ({
  status: "published",
  starts_at: "2026-12-10T08:00:00Z",
  timezone: "Europe/Warsaw",
  ...over,
});

describe("eventTimingLabel", () => {
  it("status wydarzenia ma pierwszeństwo przed datą", () => {
    expect(eventTimingLabel(ev({ status: "live" }))).toBe("Trwa teraz");
    expect(eventTimingLabel(ev({ status: "completed" }))).toBe("Zakończone");
    expect(eventTimingLabel(ev({ status: "archived" }))).toBe("Zakończone");
  });

  it("dni kalendarzowe w strefie wydarzenia", () => {
    expect(eventTimingLabel(ev({}), new Date("2026-12-02T12:00:00Z"))).toBe("Za 8 dni");
    expect(eventTimingLabel(ev({}), new Date("2026-12-09T22:30:00Z"))).toBe("Jutro");
    // 22:30 UTC = 23:30 w Warszawie (9.12, jutro); 23:30 UTC = 00:30 w Warszawie (10.12, dziś).
    expect(eventTimingLabel(ev({}), new Date("2026-12-09T23:30:00Z"))).toBe("Dziś");
    expect(eventTimingLabel(ev({}), new Date("2026-12-10T15:00:00Z"))).toBe("Dziś");
  });

  it("po terminie albo bez daty: brak etykiety", () => {
    expect(eventTimingLabel(ev({}), new Date("2026-12-11T09:00:00Z"))).toBeNull();
    expect(eventTimingLabel(ev({ starts_at: null }))).toBeNull();
  });

  it("bez strefy: strefa domyślna (Warszawa)", () => {
    expect(eventTimingLabel(ev({ timezone: null }), new Date("2026-12-09T23:30:00Z"))).toBe("Dziś");
  });
});
