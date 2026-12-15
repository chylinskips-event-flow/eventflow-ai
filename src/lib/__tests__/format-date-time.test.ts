import { describe, it, expect } from "vitest";
import { formatDateTime, formatDateTimeRange } from "@/lib/format";

// Pełna nazwa miesiąca w dopełniaczu: dawny skrót dawał „13 maj 2027”.
const TZ = "Europe/Warsaw";

describe("formatDateTime", () => {
  it("odmienia miesiąc i zachowuje przecinek przed godziną", () => {
    expect(formatDateTime("2027-05-13T06:30:00Z", TZ)).toBe("13 maja 2027, 08:30");
    expect(formatDateTime("2026-07-15T12:00:00Z", TZ)).toBe("15 lipca 2026, 14:00");
  });

  it("liczy dzień w strefie wydarzenia", () => {
    expect(formatDateTime("2026-12-31T23:30:00Z", TZ)).toBe("1 stycznia 2027, 00:30");
  });

  it("zwraca null dla pustej wartości", () => {
    expect(formatDateTime(null, TZ)).toBeNull();
  });
});

describe("formatDateTimeRange", () => {
  it("ten sam dzień: data raz, potem zakres godzin", () => {
    expect(formatDateTimeRange("2027-05-13T06:30:00Z", "2027-05-13T15:00:00Z", TZ)).toBe(
      "13 maja 2027, 08:30 – 17:00",
    );
  });

  it("różne dni: pełna data po obu stronach", () => {
    expect(formatDateTimeRange("2027-05-13T06:30:00Z", "2027-05-14T15:00:00Z", TZ)).toBe(
      "13 maja 2027, 08:30 – 14 maja 2027, 17:00",
    );
  });
});
