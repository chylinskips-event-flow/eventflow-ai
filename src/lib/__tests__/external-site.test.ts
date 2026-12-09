import { describe, expect, it } from "vitest";
import { displaySiteUrl, parseExternalSiteUrl } from "@/lib/external-site";
import { computeChecklist, type ChecklistData } from "@/lib/event-checklist";

describe("adres własnej strony", () => {
  it("dopisuje https, akceptuje http(s), odrzuca śmieci", () => {
    expect(parseExternalSiteUrl("fundacja.pl/forum")).toEqual({ ok: true, url: "https://fundacja.pl/forum" });
    expect(parseExternalSiteUrl("http://fundacja.pl")).toEqual({ ok: true, url: "http://fundacja.pl/" });
    expect(parseExternalSiteUrl("  ")).toEqual({ ok: true, url: null });
    expect(parseExternalSiteUrl("javascript:alert(1)").ok).toBe(false);
    expect(parseExternalSiteUrl("nie adres").ok).toBe(false);
    expect(parseExternalSiteUrl("localhost").ok).toBe(false);
    expect(parseExternalSiteUrl(`https://a.pl/${"x".repeat(600)}`).ok).toBe(false);
  });

  it("krótka postać do wyświetlenia", () => {
    expect(displaySiteUrl("https://fundacja.pl/forum/")).toBe("fundacja.pl/forum");
  });
});

describe("lista przygotowań przy własnej stronie", () => {
  const base: ChecklistData = {
    eventId: "e1",
    status: "draft",
    startsAt: "2027-01-01T10:00:00Z",
    endsAt: "2027-01-01T12:00:00Z",
    location: null,
    logoUrl: null,
    primaryColor: null,
    registrationOpen: true,
    ticketTypes: 0,
    sessions: 0,
    speakers: 0,
    partners: 0,
    publicUrl: "https://eventro.pl/e/x",
  };

  it("bez własnej strony program jest wymagany", () => {
    const c = computeChecklist(base);
    expect(c.steps.find((s) => s.key === "program")?.optional).toBe(false);
    expect(c.steps.find((s) => s.key === "wyglad")?.title).toBe("Wygląd strony");
  });

  it("z własną stroną program opcjonalny, wygląd jako logo i kolor, link do strony organizatora", () => {
    const c = computeChecklist({ ...base, status: "published", externalSiteUrl: "https://fundacja.pl/forum" });
    expect(c.steps.find((s) => s.key === "program")?.optional).toBe(true);
    expect(c.steps.find((s) => s.key === "wyglad")?.title).toBe("Logo i kolor");
    expect(c.steps.find((s) => s.key === "publikacja")?.extraLink).toEqual({ href: "https://fundacja.pl/forum", label: "Twoja strona" });
    expect(c.total).toBe(4);
  });
});
