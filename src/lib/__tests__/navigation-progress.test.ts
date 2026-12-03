import { afterEach, describe, expect, it, vi } from "vitest";
import {
  NAVIGATION_TIMEOUT_MS,
  finishNavigation,
  getNavigationState,
  inScope,
  internalNavigationTarget,
  pathOf,
  startNavigation,
  subscribeNavigation,
} from "@/lib/navigation-progress";

const HERE = "https://eventro.pl/admin/events/1/attendees?q=a#top";
const click = (href: string | null, over: Partial<Parameters<typeof internalNavigationTarget>[0]> = {}) =>
  internalNavigationTarget({ href, target: null, download: false, button: 0, modifier: false, ...over }, HERE);

describe("cel kliknięcia", () => {
  it("link wewnętrzny do innej strony albo innego zapytania", () => {
    expect(click("/admin/events/1/tickets")).toBe("/admin/events/1/tickets");
    expect(click("tickets")).toBe("/admin/events/1/tickets");
    expect(click("/admin/events/1/attendees?q=b")).toBe("/admin/events/1/attendees?q=b");
    expect(click("https://eventro.pl/admin")).toBe("/admin");
  });

  it("pomija nową kartę, pobieranie, inne domeny, kotwice i tę samą stronę", () => {
    expect(click("/admin", { target: "_blank" })).toBeNull();
    expect(click("/admin", { modifier: true })).toBeNull();
    expect(click("/admin", { button: 1 })).toBeNull();
    expect(click("/admin/x.csv", { download: true })).toBeNull();
    expect(click("https://example.com/")).toBeNull();
    expect(click("mailto:a@b.pl")).toBeNull();
    expect(click("#sekcja")).toBeNull();
    expect(click("/admin/events/1/attendees?q=a")).toBeNull();
    expect(click(null)).toBeNull();
    expect(click("/admin", { target: "_self" })).toBe("/admin");
  });
});

describe("obszar", () => {
  it("prefiks ścieżki, pusty = wszystko", () => {
    expect(inScope("/admin/events/1", "/admin/events/1")).toBe(true);
    expect(inScope("/admin/events/1/tickets", "/admin/events/1")).toBe(true);
    expect(inScope("/admin/events/12", "/admin/events/1")).toBe(false);
    expect(inScope("/admin", "/admin/events/1")).toBe(false);
    expect(inScope("/agenda", "")).toBe(true);
    expect(pathOf("/a/b?x=1")).toBe("/a/b");
    expect(pathOf("/a/b")).toBe("/a/b");
  });
});

describe("stan przejścia", () => {
  afterEach(() => {
    finishNavigation();
    vi.useRealTimers();
  });

  it("start i koniec powiadamiają subskrybentów", () => {
    const listener = vi.fn();
    const off = subscribeNavigation(listener);
    startNavigation("/x");
    expect(getNavigationState()).toEqual({ pending: true, target: "/x" });
    finishNavigation();
    expect(getNavigationState().pending).toBe(false);
    finishNavigation(); // już zakończone — bez kolejnego powiadomienia
    expect(listener).toHaveBeenCalledTimes(2);
    off();
  });

  it("anulowane przejście kończy się samo po limicie czasu", () => {
    vi.useFakeTimers();
    startNavigation("/x");
    vi.advanceTimersByTime(NAVIGATION_TIMEOUT_MS - 1);
    expect(getNavigationState().pending).toBe(true);
    vi.advanceTimersByTime(1);
    expect(getNavigationState().pending).toBe(false);
  });
});
