import { describe, expect, it } from "vitest";
import { currentAccess, selectionCounts, type PlatformSelection } from "@/lib/platform-selection";

const sel = (plan_key: string, extra: Partial<PlatformSelection> = {}): PlatformSelection => ({
  plan_key,
  plan_name: plan_key.toUpperCase(),
  plan_active: true,
  selected_by_email: null,
  created_at: "2026-12-01T10:00:00Z",
  updated_at: "2026-12-01T10:00:00Z",
  ...extra,
});

const free = { planKey: "free", planName: "Free" };

describe("currentAccess", () => {
  it("billing wyłączony, bez wyboru → pełny dostęp pilotażu", () => {
    expect(currentAccess(false, null, free)).toEqual({ kind: "pilot", label: "Pełny dostęp (pilotaż)" });
  });

  it("billing wyłączony, wybrany pakiet → obowiązuje wybór", () => {
    expect(currentAccess(false, sel("pro"), free)).toEqual({ kind: "selection", label: "PRO", planKey: "pro" });
  });

  it("nieaktywny wybrany pakiet → pełny dostęp pilotażu", () => {
    expect(currentAccess(false, sel("pro", { plan_active: false }), free).kind).toBe("pilot");
  });

  it("billing włączony → plan efektywny, wybór ignorowany", () => {
    expect(currentAccess(true, sel("pro"), free)).toEqual({ kind: "billing", label: "Free", planKey: "free" });
  });
});

describe("selectionCounts", () => {
  it("liczy aktywne wybory od najczęstszego, pomija brak wyboru i nieaktywne", () => {
    expect(
      selectionCounts([sel("pro"), null, sel("business"), sel("pro"), sel("free", { plan_active: false })]),
    ).toEqual([
      { planKey: "pro", name: "PRO", count: 2 },
      { planKey: "business", name: "BUSINESS", count: 1 },
    ]);
  });
});
