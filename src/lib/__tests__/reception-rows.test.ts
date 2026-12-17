import { describe, expect, it } from "vitest";
import type { ReceptionAttendee } from "@/lib/reception";
import {
  applyCheckInResult,
  applyUndo,
  checkInTimestamp,
  mergePresence,
  NO_ACCESS_ROW_MESSAGE,
  removeRow,
  STALE_ROW_MESSAGE,
  staleRowMessage,
} from "@/lib/reception-rows";

// Luka 7: panel recepcji nanosi wyniki akcji na listę lokalnie i scala stan z innych stanowisk,
// nie nadpisując własnych świeżych zmian.

const row = (id: string, at: string | null = null): ReceptionAttendee => ({
  id,
  first_name: "Imię",
  last_name: id,
  company: "Firma",
  checked_in_at: at,
});

const T1 = "2026-12-10T08:00:00.000Z";
const T2 = "2026-12-10T09:30:00.000Z";
const NOW = "2026-12-10T10:00:00.000Z";

describe("applyCheckInResult", () => {
  it("nowe wejście: godzina z serwera w tym wierszu, reszta bez zmian (ta sama tożsamość)", () => {
    const rows = [row("a"), row("b")];
    const next = applyCheckInResult(rows, { ok: true, name: "X", alreadyCheckedIn: false, attendeeId: "a", checkedInAt: T1 }, NOW);
    expect(next[0].checked_in_at).toBe(T1);
    expect(next[1]).toBe(rows[1]);
  });

  it("nowe wejście bez godziny z serwera: bieżąca godzina", () => {
    const next = applyCheckInResult([row("a")], { ok: true, name: "X", alreadyCheckedIn: false, attendeeId: "a" }, NOW);
    expect(next[0].checked_in_at).toBe(NOW);
  });

  it("„już zameldowany”: godzina pierwszego wejścia", () => {
    const next = applyCheckInResult([row("a", T2)], { ok: true, name: "X", alreadyCheckedIn: true, checkedInAt: T1, attendeeId: "a" }, NOW);
    expect(next[0].checked_in_at).toBe(T1);
  });

  it("osoba spoza listy (dopisana później): nowy wiersz z imieniem i nazwiskiem w first_name", () => {
    const next = applyCheckInResult([row("a")], { ok: true, name: "Ola Nowak", alreadyCheckedIn: false, attendeeId: "z", checkedInAt: T1 }, NOW);
    expect(next).toHaveLength(2);
    expect(next[1]).toEqual({ id: "z", first_name: "Ola Nowak", last_name: null, company: null, checked_in_at: T1 });
  });

  it("„już zameldowany” bez godziny z serwera: wiersz bez zmian (nie zgadujemy bieżącej godziny)", () => {
    const rows = [row("a"), row("b", T1)];
    const already = (id: string) =>
      ({ ok: true, name: "X", alreadyCheckedIn: true, attendeeId: id, checkedInAt: "" }) as const;
    expect(applyCheckInResult(rows, already("a"), NOW)).toBe(rows);
    expect(applyCheckInResult(rows, already("b"), NOW)).toBe(rows);
    // Osoby spoza listy też nie dopisujemy z wymyśloną godziną.
    expect(applyCheckInResult(rows, already("z"), NOW)).toBe(rows);
    const missing = { ok: true, name: "X", alreadyCheckedIn: true, attendeeId: "a" } as unknown as Parameters<
      typeof applyCheckInResult
    >[1];
    expect(applyCheckInResult(rows, missing, NOW)).toBe(rows);
  });

  it("błąd lub wynik bez id: lista bez zmian", () => {
    const rows = [row("a")];
    expect(applyCheckInResult(rows, { ok: false, error: "not_found" }, NOW)).toBe(rows);
    expect(applyCheckInResult(rows, { ok: true, name: "X", alreadyCheckedIn: false }, NOW)).toBe(rows);
  });
});

describe("checkInTimestamp", () => {
  it("godzina z serwera, nowa bez godziny → now, „już” bez godziny i błąd → null", () => {
    expect(checkInTimestamp({ ok: true, name: "X", alreadyCheckedIn: false, attendeeId: "a", checkedInAt: T1 }, NOW)).toBe(T1);
    expect(checkInTimestamp({ ok: true, name: "X", alreadyCheckedIn: false, attendeeId: "a" }, NOW)).toBe(NOW);
    expect(checkInTimestamp({ ok: true, name: "X", alreadyCheckedIn: true, attendeeId: "a", checkedInAt: T2 }, NOW)).toBe(T2);
    expect(checkInTimestamp({ ok: true, name: "X", alreadyCheckedIn: true, attendeeId: "a", checkedInAt: "" }, NOW)).toBeNull();
    expect(checkInTimestamp({ ok: true, name: "X", alreadyCheckedIn: false }, NOW)).toBeNull();
    expect(checkInTimestamp({ ok: false, error: "not_found" }, NOW)).toBeNull();
  });
});

describe("nieaktualny wiersz (meldowanie z listy odrzucone)", () => {
  it("not_found / not_approved → komunikat o liście zatwierdzonych; no_access → o uprawnieniu", () => {
    expect(staleRowMessage({ ok: false, error: "not_found" })).toBe(STALE_ROW_MESSAGE);
    expect(staleRowMessage({ ok: false, error: "not_approved" })).toBe(STALE_ROW_MESSAGE);
    expect(staleRowMessage({ ok: false, error: "no_access", name: "Ola" })).toBe(NO_ACCESS_ROW_MESSAGE);
    expect(STALE_ROW_MESSAGE).toBe("Tej osoby nie ma już na liście zatwierdzonych — lista została zaktualizowana.");
  });

  it("sukces i wyłączony link to nie nieaktualny wiersz", () => {
    expect(staleRowMessage({ ok: true, name: "X", alreadyCheckedIn: false, attendeeId: "a" })).toBeNull();
    expect(staleRowMessage({ ok: false, error: "link_inactive" })).toBeNull();
  });

  it("removeRow usuwa tylko ten wiersz; brak wiersza = ta sama tablica", () => {
    const rows = [row("a"), row("b", T1), row("c")];
    const next = removeRow(rows, "b");
    expect(next.map((r) => r.id)).toEqual(["a", "c"]);
    expect(next[0]).toBe(rows[0]);
    expect(removeRow(rows, "z")).toBe(rows);
    // Działa też dla wierszy posiłków / wejść (inne pole godziny).
    const meal = [{ id: "m1", redeemed_at: null }, { id: "m2", redeemed_at: T1 }];
    expect(removeRow(meal, "m1")).toEqual([{ id: "m2", redeemed_at: T1 }]);
  });
});

describe("applyUndo", () => {
  it("wiersz wraca do „jeszcze nie”", () => {
    const next = applyUndo([row("a", T1), row("b", T1)], "a");
    expect(next.map((r) => r.checked_in_at)).toEqual([null, T1]);
  });
});

describe("mergePresence", () => {
  it("wiersze z mapy dostają godzinę z mapy, pozostałe są nieobecne", () => {
    const rows = [row("a"), row("b", T1), row("c", T2)];
    const next = mergePresence(rows, [["a", T1], ["c", T2]], new Map(), 1000);
    expect(next.map((r) => r.checked_in_at)).toEqual([T1, null, T2]);
    expect(next[2]).toBe(rows[2]);
  });

  it("nie nadpisuje wierszy zmienionych lokalnie po starcie zapytania", () => {
    const rows = [row("a", NOW), row("b"), row("c", T1)];
    // a: zameldowany lokalnie w trakcie zapytania; b: cofnięty lokalnie w trakcie; c: zmiana sprzed zapytania.
    const edits = new Map([["a", 1500], ["b", 2000], ["c", 500]]);
    const next = mergePresence(rows, [["b", T1]], edits, 1000);
    expect(next[0].checked_in_at).toBe(NOW);
    expect(next[1].checked_in_at).toBeNull();
    expect(next[2].checked_in_at).toBeNull();
  });

  it("bez zmian zwraca tę samą tablicę (bez zbędnego renderu)", () => {
    const rows = [row("a", T1), row("b")];
    expect(mergePresence(rows, [["a", T1]], new Map(), 1000)).toBe(rows);
  });
});
