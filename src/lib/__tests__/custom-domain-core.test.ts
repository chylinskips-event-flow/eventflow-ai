import { describe, expect, it } from "vitest";
import {
  customDomainState,
  isApexDomain,
  isCustomEventHost,
  normalizeDomain,
  recordName,
  requiredDnsRecord,
  validateCustomDomain,
} from "@/lib/custom-domain-core";

describe("normalizeDomain", () => {
  it("usuwa protokół, ścieżkę, port, kropkę na końcu i wielkie litery; polskie znaki → punycode", () => {
    expect(normalizeDomain(" HTTPS://Konferencja.Firma.PL/agenda?x=1 ")).toBe("konferencja.firma.pl");
    expect(normalizeDomain("konferencja.firma.pl:443")).toBe("konferencja.firma.pl");
    expect(normalizeDomain("konferencja.firma.pl.")).toBe("konferencja.firma.pl");
    expect(normalizeDomain("zażółć.pl")).toMatch(/^xn--[a-z0-9-]+\.pl$/);
    expect(normalizeDomain("")).toBe("");
  });
});

describe("validateCustomDomain", () => {
  const root = "eventro.pl";
  it("przyjmuje domenę firmy i subdomenę", () => {
    expect(validateCustomDomain("konferencja.firma.pl", root)).toEqual({ ok: true, domain: "konferencja.firma.pl" });
    expect(validateCustomDomain("firma.com.pl", root)).toEqual({ ok: true, domain: "firma.com.pl" });
  });
  it.each(["", "localhost", "127.0.0.1", "eventro.pl", "forum.eventro.pl", "app.vercel.app", "bez-kropki", "zla_domena.pl", "x.123"])(
    "odrzuca %s",
    (value) => {
      expect(validateCustomDomain(value, root).ok).toBe(false);
    },
  );
});

describe("rekordy DNS", () => {
  it("subdomena → CNAME z nazwą części przed domeną; domena główna → A", () => {
    expect(isApexDomain("firma.pl")).toBe(true);
    expect(isApexDomain("firma.com.pl")).toBe(true);
    expect(isApexDomain("konferencja.firma.pl")).toBe(false);
    expect(recordName("konferencja.firma.pl")).toBe("konferencja");
    expect(recordName("a.b.firma.com.pl")).toBe("a.b");
    expect(requiredDnsRecord("konferencja.firma.pl")).toEqual({ type: "CNAME", name: "konferencja", value: "cname.vercel-dns.com" });
    expect(requiredDnsRecord("firma.pl")).toEqual({ type: "A", name: "@", value: "76.76.21.21" });
  });
  it("zalecenia z Vercela mają pierwszeństwo", () => {
    expect(requiredDnsRecord("konferencja.firma.pl", { cname: "abc.vercel-dns-016.com" }).value).toBe("abc.vercel-dns-016.com");
    expect(requiredDnsRecord("firma.pl", { ipv4: "216.198.79.1" }).value).toBe("216.198.79.1");
  });
});

describe("isCustomEventHost", () => {
  const root = "eventro.pl";
  it("tylko obce domeny (nie platforma, nie vercel.app, nie localhost)", () => {
    expect(isCustomEventHost("konferencja.firma.pl", root)).toBe(true);
    expect(isCustomEventHost("eventro.pl", root)).toBe(false);
    expect(isCustomEventHost("www.eventro.pl", root)).toBe(false);
    expect(isCustomEventHost("forum.eventro.pl", root)).toBe(false);
    expect(isCustomEventHost("eventro-git-x.vercel.app", root)).toBe(false);
    expect(isCustomEventHost("localhost", root)).toBe(false);
    expect(isCustomEventHost("10.0.0.1", root)).toBe(false);
    expect(isCustomEventHost("konferencja.firma.pl", undefined)).toBe(false);
  });
});

describe("customDomainState", () => {
  it("kolejność: projekt → własność (TXT) → weryfikacja → DNS", () => {
    const own = { ownershipVerified: true };
    expect(customDomainState({ inProject: false, ...own, verified: false, misconfigured: null })).toBe("error");
    expect(customDomainState({ inProject: true, ownershipVerified: false, verified: true, misconfigured: false })).toBe("pending_ownership");
    expect(customDomainState({ inProject: true, ...own, verified: false, misconfigured: false })).toBe("pending_verification");
    expect(customDomainState({ inProject: true, ...own, verified: true, misconfigured: true })).toBe("pending_dns");
    expect(customDomainState({ inProject: true, ...own, verified: true, misconfigured: null })).toBe("pending_dns");
    expect(customDomainState({ inProject: true, ...own, verified: true, misconfigured: false })).toBe("active");
  });

  it("rekord TXT potwierdzenia własności: nazwa względem domeny głównej, wartość z kodem", async () => {
    const { ownershipRecord, txtRecordsContain, ownershipHost } = await import("../custom-domain-core");
    expect(ownershipRecord("konferencja.firma.pl", "abc")).toEqual({ type: "TXT", name: "_eventro.konferencja", value: "eventro-verify=abc" });
    expect(ownershipRecord("firma.pl", "abc")).toEqual({ type: "TXT", name: "_eventro", value: "eventro-verify=abc" });
    expect(ownershipHost("firma.pl")).toBe("_eventro.firma.pl");
    expect(txtRecordsContain([["v=spf1"], ["eventro-", "verify=abc"]], "abc")).toBe(true);
    expect(txtRecordsContain([["eventro-verify=abcd"]], "abc")).toBe(false);
  });
});
