import { describe, expect, it } from "vitest";
import {
  hostVariants,
  isEventroHost,
  normalizeExternalSiteUrl,
  shouldSendToExternalSite,
  ticketLinkNote,
  validExternalSiteUrl,
} from "@/lib/external-site";

// Strona wydarzenia u organizatora: walidacja adresu i kiedy gość trafia na stronę organizatora.

const ROOT = "eventro.pl";

describe("adres strony wydarzenia u organizatora", () => {
  it("pusty adres wyłącza przekierowanie", () => {
    expect(normalizeExternalSiteUrl("", ROOT)).toEqual({ ok: true, value: null });
    expect(normalizeExternalSiteUrl("   ", ROOT)).toEqual({ ok: true, value: null });
    expect(normalizeExternalSiteUrl(null, ROOT)).toEqual({ ok: true, value: null });
  });

  it("poprawny adres https (także bez protokołu)", () => {
    expect(normalizeExternalSiteUrl("https://konferencja.pl/2027?ref=x", ROOT)).toEqual({
      ok: true,
      value: "https://konferencja.pl/2027?ref=x",
    });
    expect(normalizeExternalSiteUrl("konferencja.pl", ROOT)).toEqual({ ok: true, value: "https://konferencja.pl/" });
  });

  it("odrzuca http, inne protokoły, login w adresie i adresy bez domeny", () => {
    expect(normalizeExternalSiteUrl("http://konferencja.pl", ROOT)).toMatchObject({ ok: false });
    expect(normalizeExternalSiteUrl("javascript:alert(1)", ROOT)).toMatchObject({ ok: false });
    expect(normalizeExternalSiteUrl("https://jan:haslo@konferencja.pl", ROOT)).toMatchObject({ ok: false });
    expect(normalizeExternalSiteUrl("https://localhost:3000", ROOT)).toMatchObject({ ok: false });
    expect(normalizeExternalSiteUrl("nie adres", ROOT)).toMatchObject({ ok: false });
  });

  it("odrzuca adres w domenie Eventro (pętla przekierowań)", () => {
    expect(normalizeExternalSiteUrl("https://eventro.pl/e/targi", ROOT)).toMatchObject({ ok: false });
    expect(normalizeExternalSiteUrl("https://targi.eventro.pl", ROOT)).toMatchObject({ ok: false });
    expect(normalizeExternalSiteUrl("https://EVENTRO.PL", ROOT)).toMatchObject({ ok: false });
  });

  it("odrzuca adres dłuższy niż 500 znaków", () => {
    expect(normalizeExternalSiteUrl(`https://konferencja.pl/${"a".repeat(500)}`, ROOT)).toMatchObject({ ok: false });
  });
});

describe("kiedy gość trafia na stronę organizatora", () => {
  const url = "https://konferencja.pl/";
  it("każde wydarzenie poza szkicem, jeśli ma adres", () => {
    expect(shouldSendToExternalSite({ status: "published", external_site_url: url })).toBe(true);
    expect(shouldSendToExternalSite({ status: "live", external_site_url: url })).toBe(true);
    expect(shouldSendToExternalSite({ status: "completed", external_site_url: url })).toBe(true);
    expect(shouldSendToExternalSite({ status: "draft", external_site_url: url })).toBe(false);
    expect(shouldSendToExternalSite({ status: "published", external_site_url: null })).toBe(false);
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
    expect(normalizeExternalSiteUrl("https://eventro.pl./e/x", ROOT)).toMatchObject({ ok: false });
    expect(normalizeExternalSiteUrl("https://x.vercel.app/e/x", ROOT)).toMatchObject({ ok: false });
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
    expect(validExternalSiteUrl("https://targi.eventro.pl", ROOT)).toBeNull();
    expect(validExternalSiteUrl(null, ROOT)).toBeNull();
  });
});
