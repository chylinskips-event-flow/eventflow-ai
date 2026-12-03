import { describe, it, expect } from "vitest";
import { badgeBgStoragePath, eventLogoStoragePath } from "@/lib/event-assets";

const base = "https://x.supabase.co/storage/v1/object/public/event-logos/";

describe("badgeBgStoragePath", () => {
  it("zwraca ścieżkę tła tego wydarzenia", () => {
    expect(badgeBgStoragePath("ev1", `${base}ev1/badge-bg-123.webp`)).toBe("ev1/badge-bg-123.webp");
    expect(badgeBgStoragePath("ev1", `${base}ev1/badge-bg-123.webp?v=2`)).toBe("ev1/badge-bg-123.webp");
  });

  it("nie zwraca logo, cudzych plików ani podejrzanych ścieżek", () => {
    expect(badgeBgStoragePath("ev1", null)).toBeNull();
    expect(badgeBgStoragePath("ev1", `${base}ev1/logo-1.png`)).toBeNull();
    expect(badgeBgStoragePath("ev1", `${base}ev2/badge-bg-1.webp`)).toBeNull();
    expect(badgeBgStoragePath("ev1", `${base}ev1/badge-bg-../../ev2/logo.png`)).toBeNull();
    expect(badgeBgStoragePath("ev1", "https://elsewhere.example/ev1/badge-bg-1.webp")).toBeNull();
  });
});

describe("eventLogoStoragePath", () => {
  it("zwraca ścieżkę logo tego wydarzenia, nie tła ani cudzego logo", () => {
    expect(eventLogoStoragePath("ev1", `${base}ev1/logo-5.png`)).toBe("ev1/logo-5.png");
    expect(eventLogoStoragePath("ev1", `${base}ev1/badge-bg-5.png`)).toBeNull();
    expect(eventLogoStoragePath("ev1", `${base}ev2/logo-5.png`)).toBeNull();
  });
});
