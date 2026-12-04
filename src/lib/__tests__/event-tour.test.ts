import { describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({ usePathname: () => "/" }));
vi.mock("next/link", () => ({ default: () => null }));
vi.mock("@/components/logo", () => ({ Logo: () => null }));

const { TOUR_STEPS, shouldAutoStartTour } = await import("../event-tour");
const { buildNavSections } = await import("@/app/(organizer)/admin/events/[eventId]/event-sidebar");

describe("samouczek panelu wydarzenia", () => {
  it("startuje sam tylko przy pierwszym wejściu, nie w testach automatycznych; ?samouczek=1 wymusza", () => {
    expect(shouldAutoStartTour({ done: false, automated: false, forced: false })).toBe(true);
    expect(shouldAutoStartTour({ done: true, automated: false, forced: false })).toBe(false);
    expect(shouldAutoStartTour({ done: false, automated: true, forced: false })).toBe(false);
    expect(shouldAutoStartTour({ done: true, automated: true, forced: true })).toBe(true);
  });

  it("każdy krok z menu wskazuje istniejącą pozycję menu wydarzenia", () => {
    const base = "/admin/events/ev1";
    const paths = buildNavSections(base, { gamificationEnabled: true, hasLottery: true })
      .flatMap((s) => s.items.map((i) => `nav:${i.href.slice(base.length) || "/"}`));
    const navTargets = TOUR_STEPS.map((s) => s.target).filter((t): t is string => !!t && t.startsWith("nav:"));
    expect(navTargets.length).toBeGreaterThan(5);
    for (const t of navTargets) expect(paths).toContain(t);
    expect(TOUR_STEPS.length).toBeLessThanOrEqual(12);
  });
});
