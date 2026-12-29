import { describe, expect, it } from "vitest";
import {
  PARTNER_ATTENDEE_MESSAGES,
  canResendTicket,
  isMissingPartnerAttendeesSchema,
  parseAttendeeQuota,
  partnerTicketDailyLimit,
  ticketStatusText,
  parsePartnerAttendeeForm,
  quotaLabel,
  readAddResult,
  remainingSlots,
} from "@/lib/partner-attendees-core";

// Bilety partnera — czysta logika: formularz, limit, wynik RPC, ponowna wysyłka, brak migracji.

const form = (v: Record<string, string>) => (k: string) => v[k] ?? null;

describe("formularz osoby partnera", () => {
  it("imię, nazwisko i e-mail (znormalizowany)", () => {
    expect(parsePartnerAttendeeForm(form({ first_name: "  Anna ", last_name: "Nowak  Kowalska", email: " Anna@Firma.PL " }))).toEqual({
      ok: true,
      value: { firstName: "Anna", lastName: "Nowak Kowalska", email: "anna@firma.pl" },
    });
  });
  it("brak imienia lub nazwiska / zły e-mail → błąd", () => {
    expect(parsePartnerAttendeeForm(form({ last_name: "Nowak", email: "a@b.pl" }))).toMatchObject({ ok: false });
    expect(parsePartnerAttendeeForm(form({ first_name: "Anna", last_name: "Nowak", email: "nie-mail" }))).toEqual({
      ok: false,
      error: "Podaj poprawny adres e-mail.",
    });
  });
});

describe("limit partnera", () => {
  it("0–1000, liczba całkowita", () => {
    expect(parseAttendeeQuota("0")).toBe(0);
    expect(parseAttendeeQuota(" 25 ")).toBe(25);
    expect(parseAttendeeQuota("1000")).toBe(1000);
    expect(parseAttendeeQuota("1001")).toBeNull();
    expect(parseAttendeeQuota("-1")).toBeNull();
    expect(parseAttendeeQuota("2.5")).toBeNull();
    expect(parseAttendeeQuota("")).toBeNull();
    expect(parseAttendeeQuota(null)).toBeNull();
  });
  it("wolne miejsca nigdy ujemne; licznik „X z Y”", () => {
    expect(remainingSlots(10, 3)).toBe(7);
    expect(remainingSlots(2, 5)).toBe(0);
    expect(quotaLabel(10, 3)).toBe("3 z 10");
  });
});

describe("wynik add_partner_attendee", () => {
  it("znane wyniki z identyfikatorem", () => {
    expect(readAddResult({ result: "added", attendee_id: "a1", used: 1, quota: 5 })).toEqual({ result: "added", attendeeId: "a1" });
    expect(readAddResult({ result: "quota" })).toEqual({ result: "quota", attendeeId: null });
  });
  it("nieznany kształt → null", () => {
    expect(readAddResult(null)).toBeNull();
    expect(readAddResult({ result: "cokolwiek" })).toBeNull();
    expect(readAddResult("added")).toBeNull();
  });
  it("komunikat dla zajętego adresu nie zdradza, kto go zapisał", () => {
    expect(PARTNER_ATTENDEE_MESSAGES.unavailable).not.toMatch(/partner|organizator|zarejestrowan[ay] przez/i);
  });
});

describe("ponowna wysyłka biletu", () => {
  const now = Date.parse("2026-12-18T12:00:00Z");
  it("bez wcześniejszej wysyłki albo po 10 min → można", () => {
    expect(canResendTicket(null, now)).toBe(true);
    expect(canResendTicket("2026-12-18T11:50:00Z", now)).toBe(true);
  });
  it("przed upływem 10 min → nie", () => {
    expect(canResendTicket("2026-12-18T11:55:00Z", now)).toBe(false);
  });
});

describe("brak migracji", () => {
  it("kody braku kolumny / funkcji / tabeli", () => {
    for (const code of ["42703", "42883", "PGRST202", "PGRST204", "42P01", "PGRST205"]) {
      expect(isMissingPartnerAttendeesSchema({ code })).toBe(true);
    }
    expect(isMissingPartnerAttendeesSchema({ code: "23505" })).toBe(false);
    expect(isMissingPartnerAttendeesSchema(null)).toBe(false);
  });
});

describe("dzienny limit maili partnera", () => {
  it("2 × limit osób, co najmniej 20", () => {
    expect(partnerTicketDailyLimit(0)).toBe(20);
    expect(partnerTicketDailyLimit(1)).toBe(20);
    expect(partnerTicketDailyLimit(10)).toBe(20);
    expect(partnerTicketDailyLimit(30)).toBe(60);
    expect(partnerTicketDailyLimit(1000)).toBe(2000);
  });
});

describe("napis o bilecie", () => {
  it("wysłany: data wysyłki", () => {
    expect(ticketStatusText("18.12.2026, 12:00", "partner")).toBe("Bilet wysłany: 18.12.2026, 12:00");
  });
  it("niewysłany: nie „w drodze”, tylko podpowiedź ponownej wysyłki (limit maili mógł zatrzymać bilet)", () => {
    expect(ticketStatusText(null, "partner")).not.toMatch(/w drodze/);
    expect(ticketStatusText(null, "partner")).toMatch(/wyślij go ponownie/);
    expect(ticketStatusText(null, "organizer")).toMatch(/z listy uczestników/);
  });
});
