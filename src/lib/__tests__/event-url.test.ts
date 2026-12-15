import { afterEach, describe, expect, it, vi } from "vitest";
import { buildEventApexUrl, buildEventBasePath, buildEventInternalPath } from "@/lib/event-url";

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("buildEventApexUrl", () => {
  it("z NEXT_PUBLIC_ROOT_DOMAIN zwraca adres krótki adres apex /<slug>, nie subdomenę", () => {
    vi.stubEnv("NEXT_PUBLIC_ROOT_DOMAIN", "eventro.pl");
    expect(buildEventApexUrl("nextstoplodz", "https://eventro.pl")).toBe(
      "https://eventro.pl/nextstoplodz",
    );
  });

  it("ignoruje origin subdomeny i zawsze wskazuje apex", () => {
    vi.stubEnv("NEXT_PUBLIC_ROOT_DOMAIN", "eventro.pl");
    expect(buildEventApexUrl("nextstoplodz", "https://nextstoplodz.eventro.pl")).toBe(
      "https://eventro.pl/nextstoplodz",
    );
  });

  it("bez NEXT_PUBLIC_ROOT_DOMAIN używa origin (dev/preview)", () => {
    vi.stubEnv("NEXT_PUBLIC_ROOT_DOMAIN", "");
    expect(buildEventApexUrl("nextstoplodz", "http://localhost:3000")).toBe(
      "http://localhost:3000/nextstoplodz",
    );
    expect(
      buildEventApexUrl("nextstoplodz", "https://eventflow-ai-git-x.vercel.app"),
    ).toBe("https://eventflow-ai-git-x.vercel.app/nextstoplodz");
  });

  it("pozwala dokleić ścieżkę (QR kontaktu)", () => {
    vi.stubEnv("NEXT_PUBLIC_ROOT_DOMAIN", "eventro.pl");
    expect(`${buildEventApexUrl("nextstoplodz", "https://eventro.pl")}/connect/ABC123`).toBe(
      "https://eventro.pl/nextstoplodz/connect/ABC123",
    );
  });
});

describe("buildEventBasePath / buildEventInternalPath", () => {
  it("na subdomenie wydarzenia zwraca ścieżkę bez prefiksu", () => {
    vi.stubEnv("NEXT_PUBLIC_ROOT_DOMAIN", "eventro.pl");
    expect(buildEventBasePath("nextstoplodz", "https://nextstoplodz.eventro.pl")).toBe("");
    expect(
      buildEventInternalPath("nextstoplodz", "/register", "https://nextstoplodz.eventro.pl"),
    ).toBe("/register");
  });

  it("na apex zwraca krótką ścieżkę /<slug>", () => {
    vi.stubEnv("NEXT_PUBLIC_ROOT_DOMAIN", "eventro.pl");
    expect(buildEventInternalPath("nextstoplodz", "/register", "https://eventro.pl")).toBe(
      "/nextstoplodz/register",
    );
  });
});

describe("adres zarezerwowany", () => {
  it("wydarzenie z nazwą zarezerwowaną (sprzed rozszerzenia listy) zostaje pod /e/<slug>", () => {
    vi.stubEnv("NEXT_PUBLIC_ROOT_DOMAIN", "eventro.pl");
    expect(buildEventApexUrl("blog", "https://eventro.pl")).toBe("https://eventro.pl/e/blog");
    expect(buildEventInternalPath("blog", "/agenda", "https://eventro.pl")).toBe("/e/blog/agenda");
  });
});
