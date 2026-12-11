import { describe, expect, it } from "vitest";
import {
  displaySiteUrl,
  hostVariants,
  isEventroHost,
  parseExternalSiteUrl,
  shouldSendToExternalSite,
  ticketLinkNote,
  validExternalSiteUrl,
} from "@/lib/external-site";
import { computeChecklist, type ChecklistData } from "@/lib/event-checklist";

const ROOT = "eventro.pl";

describe("adres własnej strony", () => {
  it("pusty adres = brak własnej strony", () => {
    expect(parseExternalSiteUrl("", ROOT)).toEqual({ ok: true, url: null });
    expect(parseExternalSiteUrl("  ", ROOT)).toEqual({ ok: true, url: null });
    expect(parseExternalSiteUrl(null, ROOT)).toEqual({ ok: true, url: null });
  });

  it("poprawny adres https (także bez protokołu i z portem)", () => {
    expect(parseExternalSiteUrl("fundacja.pl/forum", ROOT)).toEqual({ ok: true, url: "https://fundacja.pl/forum" });
    expect(parseExternalSiteUrl("konferencja.pl:8443/rejestracja", ROOT)).toEqual({
      ok: true,
      url: "https://konferencja.pl:8443/rejestracja",
    });
    expect(parseExternalSiteUrl("https://konferencja.pl/2027?ref=x", ROOT)).toEqual({
      ok: true,
      url: "https://konferencja.pl/2027?ref=x",
    });
  });

  it("http odrzucone z jasnym komunikatem (baza przyjmuje tylko https)", () => {
    expect(parseExternalSiteUrl("http://fundacja.pl", ROOT)).toEqual({
      ok: false,
      message: "Adres musi zaczynać się od https://.",
    });
  });

  it("odrzuca inne protokoły, login w adresie, adresy bez domeny i śmieci", () => {
    expect(parseExternalSiteUrl("javascript:alert(1)", ROOT).ok).toBe(false);
    expect(parseExternalSiteUrl("https://jan:haslo@konferencja.pl", ROOT).ok).toBe(false);
    expect(parseExternalSiteUrl("https://localhost:3000", ROOT).ok).toBe(false);
    expect(parseExternalSiteUrl("localhost", ROOT).ok).toBe(false);
    expect(parseExternalSiteUrl("nie adres", ROOT).ok).toBe(false);
    expect(parseExternalSiteUrl(`https://a.pl/${"x".repeat(600)}`, ROOT).ok).toBe(false);
  });

  it("przy przekierowaniu odrzuca adres w domenie Eventro i na vercel.app (pętla)", () => {
    const r = { forRedirect: true };
    expect(parseExternalSiteUrl("https://eventro.pl/e/targi", ROOT, r).ok).toBe(false);
    expect(parseExternalSiteUrl("https://targi.eventro.pl", ROOT, r).ok).toBe(false);
    expect(parseExternalSiteUrl("https://EVENTRO.PL", ROOT, r).ok).toBe(false);
    expect(parseExternalSiteUrl("https://eventro.pl./e/x", ROOT, r).ok).toBe(false);
    expect(parseExternalSiteUrl("https://x.vercel.app/e/x", ROOT, r).ok).toBe(false);
  });

  it("sam link „Oficjalna strona” może prowadzić na vercel.app (jak dotąd)", () => {
    expect(parseExternalSiteUrl("https://mojakonferencja.vercel.app", ROOT)).toEqual({
      ok: true,
      url: "https://mojakonferencja.vercel.app/",
    });
  });

  it("krótka postać do wyświetlenia", () => {
    expect(displaySiteUrl("https://fundacja.pl/forum/")).toBe("fundacja.pl/forum");
  });
});

describe("kiedy gość trafia na stronę organizatora", () => {
  const url = "https://konferencja.pl/";
  it("tylko z włączonym przekierowaniem i adresem, poza szkicem", () => {
    const on = { external_site_url: url, external_site_redirect: true };
    expect(shouldSendToExternalSite({ status: "published", ...on })).toBe(true);
    expect(shouldSendToExternalSite({ status: "live", ...on })).toBe(true);
    expect(shouldSendToExternalSite({ status: "completed", ...on })).toBe(true);
    expect(shouldSendToExternalSite({ status: "draft", ...on })).toBe(false);
    expect(shouldSendToExternalSite({ status: "published", external_site_url: null, external_site_redirect: true })).toBe(false);
  });

  it("sam adres (link „Oficjalna strona”) nie przekierowuje", () => {
    expect(shouldSendToExternalSite({ status: "published", external_site_url: url })).toBe(false);
    expect(shouldSendToExternalSite({ status: "published", external_site_url: url, external_site_redirect: false })).toBe(false);
    expect(shouldSendToExternalSite({ status: "published" })).toBe(false);
  });
});

describe("hosty prowadzące z powrotem do Eventro", () => {
  it("domena główna, subdomeny, kropka na końcu i wdrożenia Vercel", () => {
    expect(isEventroHost("eventro.pl", ROOT)).toBe(true);
    expect(isEventroHost("targi.eventro.pl", ROOT)).toBe(true);
    expect(isEventroHost("eventro.pl.", ROOT)).toBe(true);
    expect(isEventroHost("eventro-git-x-my-event-flow.vercel.app", ROOT)).toBe(true);
    expect(isEventroHost("konferencja.pl", ROOT)).toBe(false);
  });

  it("warianty z www i bez do porównania z własnymi domenami", () => {
    expect(hostVariants("www.Konferencja.pl")).toEqual(["konferencja.pl", "www.konferencja.pl"]);
    expect(hostVariants("konferencja.pl")).toEqual(["konferencja.pl", "www.konferencja.pl"]);
  });
});

describe("uwaga przy linku do biletu", () => {
  const now = new Date("2026-12-08T12:00:00Z");
  const base = { id: "t1", name: "Standard", price: 0, sales_start: null, sales_end: null, quantity_total: null };
  it("bilet w sprzedaży nie ma uwagi", () => {
    expect(ticketLinkNote(base, false, now)).toBeNull();
  });
  it("płatny bez planu, przedsprzedaż, koniec sprzedaży, wyprzedany", () => {
    expect(ticketLinkNote({ ...base, price: 100 }, false, now)).toEqual({ kind: "paid_locked" });
    expect(ticketLinkNote({ ...base, price: 100 }, true, now)).toBeNull();
    expect(ticketLinkNote({ ...base, sales_start: "2027-01-01T00:00:00Z" }, true, now)).toEqual({
      kind: "before",
      from: "2027-01-01T00:00:00Z",
    });
    expect(ticketLinkNote({ ...base, sales_end: "2026-12-01T00:00:00Z" }, true, now)).toEqual({ kind: "ended" });
    expect(ticketLinkNote({ ...base, quantity_total: 10, paid_quantity: 8, active_pending_quantity: 2 }, true, now)).toEqual({
      kind: "sold_out",
    });
  });
});

describe("adres z bazy przy wyświetlaniu strony", () => {
  it("błędny lub prowadzący do Eventro adres jest ignorowany", () => {
    expect(validExternalSiteUrl("https://konferencja.pl/", ROOT)).toBe("https://konferencja.pl/");
    expect(validExternalSiteUrl("https://", ROOT)).toBeNull();
    expect(validExternalSiteUrl("https://a b", ROOT)).toBeNull();
    expect(validExternalSiteUrl("http://konferencja.pl/", ROOT)).toBeNull();
    expect(validExternalSiteUrl("https://targi.eventro.pl", ROOT)).toBeNull();
    expect(validExternalSiteUrl(null, ROOT)).toBeNull();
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
