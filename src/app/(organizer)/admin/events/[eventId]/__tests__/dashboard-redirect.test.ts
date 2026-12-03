import { describe, it, expect, vi } from "vitest";

// Pulpit przejął adres /admin/events/[id]; Ustawienia są pod /settings.
// Dawne linki z ?tab=<zakładka ustawień> mają trafiać do Ustawień.

const getOwnEvent = vi.fn(async () => null);
vi.mock("next/navigation", () => ({
  notFound: () => {
    throw new Error("NOT_FOUND");
  },
  redirect: (url: string) => {
    throw new Error(`REDIRECT:${url}`);
  },
}));
vi.mock("@/lib/events", () => ({ getOwnEvent }));

const { default: DashboardPage } = await import("../page");

const call = (tab?: string) =>
  DashboardPage({ params: Promise.resolve({ eventId: "ev1" }), searchParams: Promise.resolve({ tab }) });

describe("Pulpit — dawne linki do Ustawień", () => {
  it("?tab=branding przekierowuje do /settings?tab=branding", async () => {
    await expect(call("branding")).rejects.toThrow("REDIRECT:/admin/events/ev1/settings?tab=branding");
    expect(getOwnEvent).not.toHaveBeenCalled();
  });

  it("bez zakładki (lub z nieznaną) zostaje na Pulpicie", async () => {
    await expect(call()).rejects.toThrow("NOT_FOUND");
    await expect(call("cokolwiek")).rejects.toThrow("NOT_FOUND");
  });
});
