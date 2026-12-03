import { describe, expect, it } from "vitest";
import {
  EDITION_COPY_OPTIONS,
  nextEditionDates,
  parseCopyOptions,
  sortEditions,
  suggestEditionName,
  suggestSeriesName,
} from "@/lib/event-series-core";

describe("suggestEditionName", () => {
  const tz = "Europe/Warsaw";
  it("zamienia rok poprzedniej edycji na nowy", () => {
    expect(suggestEditionName("Łódź Tech Forum 2026", "2026-05-10T06:00:00Z", "2027-05-10T06:00:00Z", tz)).toBe(
      "Łódź Tech Forum 2027",
    );
  });
  it("bez roku w nazwie dopisuje nowy rok; z innym rokiem zostawia nazwę", () => {
    expect(suggestEditionName("Forum Danych", "2026-05-10T06:00:00Z", "2027-05-10T06:00:00Z", tz)).toBe("Forum Danych 2027");
    expect(suggestEditionName("Gala 2025/26", "2026-05-10T06:00:00Z", "2027-05-10T06:00:00Z", tz)).toBe("Gala 2025/26");
  });
  it("rok liczony w strefie wydarzenia (sylwester)", () => {
    // 31.12.2026 23:30 w Warszawie (22:30 UTC) — rok 2026 w strefie wydarzenia.
    expect(suggestEditionName("Sylwester 2026", "2026-12-31T22:30:00Z", "2027-12-31T22:30:00Z", tz)).toBe("Sylwester 2027");
  });
});

describe("suggestSeriesName", () => {
  it("usuwa rok z nazwy", () => {
    expect(suggestSeriesName("Łódź Tech Forum 2026")).toBe("Łódź Tech Forum");
    expect(suggestSeriesName("2026 — Gala Biznesu")).toBe("Gala Biznesu");
    expect(suggestSeriesName("Konferencja")).toBe("Konferencja");
    expect(suggestSeriesName("Forum – 2026")).toBe("Forum");
  });
});

describe("nextEditionDates", () => {
  it("ten sam termin za rok, ta sama długość", () => {
    expect(nextEditionDates("2026-05-10T06:00:00.000Z", "2026-05-11T15:00:00.000Z")).toEqual({
      startsAt: "2027-05-10T06:00:00.000Z",
      endsAt: "2027-05-11T15:00:00.000Z",
    });
  });
});

describe("parseCopyOptions", () => {
  it("zaznaczone pola → true, reszta false", () => {
    const fd = new FormData();
    fd.set("copy_tickets", "on");
    fd.set("copy_agenda", "on");
    const opts = parseCopyOptions(fd);
    expect(Object.keys(opts).sort()).toEqual(EDITION_COPY_OPTIONS.map((o) => o.key).sort());
    expect(opts.tickets).toBe(true);
    expect(opts.agenda).toBe(true);
    expect(opts.partners).toBe(false);
  });
});

describe("sortEditions", () => {
  it("od najnowszej, z frekwencją", () => {
    const rows = sortEditions([
      { id: "a", name: "2025", slug: "a", status: "completed", starts_at: "2025-05-10T06:00:00Z", attendees: 200, checkedIn: 150 },
      { id: "b", name: "2026", slug: "b", status: "draft", starts_at: "2026-05-10T06:00:00Z", attendees: 0, checkedIn: 0 },
    ]);
    expect(rows.map((r) => [r.id, r.rate])).toEqual([
      ["b", null],
      ["a", 75],
    ]);
  });
});
