import { describe, expect, it } from "vitest";
import {
  countBy,
  isEventOver,
  networkingStats,
  partnerStats,
  sessionStats,
  summarizeAttendance,
  topByPoints,
  topRatedSessions,
  type AttendeeRow,
} from "@/lib/event-report-core";

const att = (status: string, checked: boolean, points = 0, name = "A"): AttendeeRow => ({
  id: Math.random().toString(36),
  status,
  checked_in_at: checked ? "2026-12-10T08:00:00Z" : null,
  points,
  first_name: name,
  last_name: null,
  company: null,
});

describe("raport po wydarzeniu", () => {
  it("frekwencja liczy tylko zatwierdzonych; obecny oczekujący się nie liczy", () => {
    const a = summarizeAttendance([att("approved", true), att("approved", true), att("approved", false), att("approved", false), att("pending", true), att("rejected", false)]);
    expect(a).toEqual({ registered: 4, pending: 1, rejected: 1, checkedIn: 2, rate: 50 });
    expect(summarizeAttendance([]).rate).toBeNull();
  });

  it("sesje: średnia ocen, pytania i ankiety; ranking pomija sesje bez ocen", () => {
    const stats = sessionStats(
      [
        { id: "s1", title: "Otwarcie", starts_at: null, room: null },
        { id: "s2", title: "Panel", starts_at: null, room: "B" },
        { id: "s3", title: "Warsztat", starts_at: null, room: null },
      ],
      [
        { session_id: "s1", rating: 4 },
        { session_id: "s1", rating: 5 },
        { session_id: "s2", rating: 5 },
        { session_id: "s2", rating: null },
      ],
      [{ session_id: "s2" }, { session_id: "s2" }],
      [{ session_id: "s3" }],
    );
    expect(stats.map((s) => [s.id, s.average, s.ratings, s.questions, s.polls])).toEqual([
      ["s1", 4.5, 2, 0, 0],
      ["s2", 5, 1, 2, 0],
      ["s3", null, 0, 0, 1],
    ]);
    expect(topRatedSessions(stats).map((s) => s.id)).toEqual(["s2", "s1"]);
  });

  it("networking: kontakty zaakceptowane, osoby bez powtórzeń, prośby oczekujące", () => {
    expect(
      networkingStats([
        { status: "accepted", requester_id: "a", recipient_id: "b" },
        { status: "accepted", requester_id: "a", recipient_id: "c" },
        { status: "pending", requester_id: "d", recipient_id: "a" },
        { status: "declined", requester_id: "e", recipient_id: "a" },
      ]),
    ).toEqual({ contacts: 2, people: 3, pending: 1 });
  });

  it("partnerzy: wycofane zgody się nie liczą, sortowanie po kontaktach", () => {
    const out = partnerStats(
      [
        { id: "p1", name: "Alfa" },
        { id: "p2", name: "Beta" },
      ],
      [
        { partner_id: "p2", withdrawn_at: null },
        { partner_id: "p2", withdrawn_at: null },
        { partner_id: "p1", withdrawn_at: "2026-12-11T00:00:00Z" },
      ],
      [{ partner_id: "p1" }],
    );
    expect(out).toEqual([
      { id: "p2", name: "Beta", leads: 2, visits: 0 },
      { id: "p1", name: "Alfa", leads: 0, visits: 1 },
    ]);
  });

  it("posiłki i ranking punktów", () => {
    expect(countBy([{ k: "m1" }, { k: "m1" }, { k: "m2" }, { k: null }], (r) => r.k)).toEqual(new Map([["m1", 2], ["m2", 1]]));
    const top = topByPoints([att("approved", true, 10, "Ola"), att("approved", false, 30, "Jan"), att("pending", false, 99, "X"), att("approved", false, 0, "Zero")]);
    expect(top.map((t) => [t.name, t.points])).toEqual([["Jan", 30], ["Ola", 10]]);
  });

  it("koniec wydarzenia: po godzinie końca albo ze statusem zakończonym", () => {
    const now = new Date("2026-12-10T18:00:00Z");
    expect(isEventOver({ ends_at: "2026-12-10T17:00:00Z", status: "live" }, now)).toBe(true);
    expect(isEventOver({ ends_at: "2026-12-10T19:00:00Z", status: "live" }, now)).toBe(false);
    expect(isEventOver({ ends_at: null, status: "completed" }, now)).toBe(true);
    expect(isEventOver({ ends_at: null, status: "published" }, now)).toBe(false);
  });
});
