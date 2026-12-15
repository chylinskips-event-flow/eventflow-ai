import { describe, expect, it } from "vitest";
import {
  conversionRate,
  deviceFrom,
  fillDays,
  isBot,
  pageFromPath,
  parseRange,
  parseVisitStats,
  visitorHash,
  visitSource,
} from "@/lib/page-visits-core";

const CHROME = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36";
const IPHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148 Safari/604.1";

describe("źródło wejścia", () => {
  it("UTM ma pierwszeństwo przed stroną polecającą", () => {
    expect(visitSource({ utmSource: " Newsletter ", utmCampaign: "Zapowiedz", referrer: "https://www.facebook.com/" })).toEqual({
      source: "newsletter",
      medium: null,
      campaign: "zapowiedz",
    });
  });

  it("znane serwisy pod wspólną nazwą, reszta po domenie", () => {
    expect(visitSource({ referrer: "https://www.google.pl/" }).source).toBe("google");
    expect(visitSource({ referrer: "https://l.facebook.com/l.php?u=x" }).source).toBe("facebook");
    expect(visitSource({ referrer: "https://lnkd.in/abc" }).source).toBe("linkedin");
    expect(visitSource({ referrer: "https://t.co/xyz" }).source).toBe("x");
    expect(visitSource({ referrer: "https://www.blog-branzowy.pl/wpis" }).source).toBe("blog-branzowy.pl");
  });

  it("bez strony polecającej albo z tej samej witryny = wejście bezpośrednie", () => {
    expect(visitSource({}).source).toBe("direct");
    expect(visitSource({ referrer: "https://konf.eventro.pl/agenda", host: "konf.eventro.pl" }).source).toBe("direct");
    expect(visitSource({ referrer: "nie-url" }).source).toBe("direct");
  });
});

describe("odwiedzający", () => {
  it("roboty i brak przeglądarki pomijane", () => {
    expect(isBot(CHROME)).toBe(false);
    expect(isBot("Googlebot/2.1")).toBe(true);
    expect(isBot("facebookexternalhit/1.1")).toBe(true);
    expect(isBot(null)).toBe(true);
  });

  it("urządzenie", () => {
    expect(deviceFrom(CHROME)).toBe("desktop");
    expect(deviceFrom(IPHONE)).toBe("mobile");
    expect(deviceFrom("Mozilla/5.0 (iPad; CPU OS 17_0 like Mac OS X)")).toBe("tablet");
  });

  it("dzienny skrót: ten sam dzień i osoba = ten sam, inny dzień = inny, 16 znaków", () => {
    const p = { salt: "s", day: "2026-12-07", eventId: "e1", ip: "1.2.3.4", userAgent: CHROME };
    expect(visitorHash(p)).toBe(visitorHash(p));
    expect(visitorHash(p)).toHaveLength(16);
    expect(visitorHash({ ...p, day: "2026-12-08" })).not.toBe(visitorHash(p));
    expect(visitorHash({ ...p, eventId: "e2" })).not.toBe(visitorHash(p));
  });

  it("podstrony liczone tylko z publicznej części", () => {
    expect(pageFromPath("/e/forum", "forum")).toBe("home");
    expect(pageFromPath("/", "forum")).toBe("home");
    expect(pageFromPath("/forum", "forum")).toBe("home");
    expect(pageFromPath("/forum/agenda", "forum")).toBe("agenda");
    expect(pageFromPath("/e/forum/agenda", "forum")).toBe("agenda");
    expect(pageFromPath("/register", "forum")).toBe("register");
    expect(pageFromPath("/e/forum/checkout/success", "forum")).toBe("checkout");
    expect(pageFromPath("/e/forum/profile", "forum")).toBeNull();
    expect(pageFromPath(42, "forum")).toBeNull();
  });
});

describe("zestawienie", () => {
  it("odporne na brakujące pola", () => {
    const s = parseVisitStats({ views: 3, daily: [{ day: "2026-12-07", views: "3", visitors: 2 }], devices: [{ device: "tv", visitors: 1 }] });
    expect(s.views).toBe(3);
    expect(s.visitors).toBe(0);
    expect(s.daily[0]).toEqual({ day: "2026-12-07", views: 3, visitors: 2, registrations: 0 });
    expect(s.devices).toEqual([]);
    expect(parseVisitStats(null).sources).toEqual([]);
  });

  it("dni bez odwiedzin jako zera", () => {
    const days = fillDays([{ day: "2026-12-06", views: 5, visitors: 4, registrations: 1 }], "2026-12-05", "2026-12-07");
    expect(days.map((d) => [d.day, d.visitors])).toEqual([
      ["2026-12-05", 0],
      ["2026-12-06", 4],
      ["2026-12-07", 0],
    ]);
  });

  it("konwersja i zakres", () => {
    expect(conversionRate(3, 40)).toBe(7.5);
    expect(conversionRate(1, 0)).toBeNull();
    expect(parseRange("7").days).toBe(7);
    expect(parseRange("x").days).toBe(30);
  });
});
