import { describe, expect, it } from "vitest";
import {
  TERMS_ACCEPTED_FIELD,
  TERMS_FINGERPRINT_FIELD,
  acceptedNotice,
  cancellationOutcome,
  cancelledSummary,
  chargeReason,
  dedupeCharges,
  deletionEffect,
  eventHasEnded,
  feeInputValue,
  formatFee,
  freeCancelUntil,
  getEventTerms,
  getNoShowConfig,
  hasNoShowColumns,
  isChargeable,
  isFeeEventOver,
  parseFeeInput,
  parseRegistrationTermsForm,
  parseStoredTerms,
  buildNoShowTerms,
  termsReminder,
} from "@/lib/no-show-core";

const TZ = "Europe/Warsaw";
const EVENT = {
  no_show_fee_net: 25000,
  free_cancel_days: 3,
  registration_invoice: "required",
  starts_at: "2027-05-13T07:00:00.000Z", // 09:00 w Warszawie
  timezone: TZ,
};
const BEFORE = new Date("2027-04-01T10:00:00Z");
const AFTER = new Date("2027-05-11T10:00:00Z");
const UNTIL = "2027-05-10T21:59:59.999Z";

const stored = (patch: Record<string, unknown> = {}) =>
  parseStoredTerms({
    attendee_id: "a1",
    event_id: "e1",
    fee_net: 25000,
    currency: "PLN",
    free_cancel_until: UNTIL,
    terms_text: getEventTerms(EVENT, BEFORE)!.text,
    accepted_at: BEFORE.toISOString(),
    approved_at: BEFORE.toISOString(),
    late_cancel: false,
    ...patch,
  })!;

describe("ustawienia wydarzenia", () => {
  it("brak kolumn (migracja niewgrana) i wartości domyślne = wyłączone", () => {
    expect(getNoShowConfig({})).toEqual({ feeNet: null, freeCancelDays: 3, invoiceMode: "off", active: false });
    expect(hasNoShowColumns({})).toBe(false);
    const defaults = { no_show_fee_net: null, free_cancel_days: 3, registration_invoice: "off" };
    expect(getNoShowConfig(defaults).active).toBe(false);
    expect(hasNoShowColumns(defaults)).toBe(true);
  });

  it("opłata albo dane do faktury włączają funkcję; zero dni nie jest dozwolone", () => {
    expect(getNoShowConfig({ no_show_fee_net: 25000, free_cancel_days: 0 })).toMatchObject({ feeNet: 25000, freeCancelDays: 3, active: true });
    expect(getNoShowConfig({ registration_invoice: "optional" })).toMatchObject({ feeNet: null, active: true });
  });
});

describe("kwoty", () => {
  it("formatowanie", () => {
    expect(formatFee(25000)).toBe("250 zł");
    expect(formatFee(25050)).toBe("250,50 zł");
    expect(formatFee(150000)).toBe("1 500 zł");
    expect(formatFee(1000000)).toBe("10 000 zł");
  });

  it("pole formularza: przecinek, kropka, spacje; poza zakresem i zły format → null", () => {
    expect(parseFeeInput("250")).toBe(25000);
    expect(parseFeeInput(" 1 500,5 ")).toBe(150050);
    expect(parseFeeInput("250.50")).toBe(25050);
    for (const bad of ["", "0", "0,99", "10000,01", "-5", "abc", "1,234"]) expect(parseFeeInput(bad), bad).toBeNull();
    expect(parseFeeInput(feeInputValue(25050))).toBe(25050);
    expect(feeInputValue(25000)).toBe("250");
  });
});

describe("termin bezpłatnego odwołania", () => {
  it("13 maja i 3 dni: do końca 10 maja czasu warszawskiego", () => {
    expect(freeCancelUntil(EVENT.starts_at, 3, TZ)).toBe(UNTIL);
  });

  it("dzień liczony w strefie wydarzenia, nie w UTC", () => {
    // 00:30 13 maja w Warszawie = 22:30 12 maja UTC.
    expect(freeCancelUntil("2027-05-12T22:30:00Z", 3, TZ)).toBe(UNTIL);
    expect(freeCancelUntil("2027-05-13T07:00:00Z", 3, "America/New_York")).toBe("2027-05-11T03:59:59.999Z");
  });

  it("zmiana czasu między terminem a wydarzeniem i w dniu terminu", () => {
    // 28 marca 2027: przejście na czas letni.
    expect(freeCancelUntil("2027-03-30T08:00:00Z", 3, TZ)).toBe("2027-03-27T22:59:59.999Z");
    expect(freeCancelUntil("2027-03-30T08:00:00Z", 2, TZ)).toBe("2027-03-28T21:59:59.999Z");
    // 31 października 2027: powrót na czas zimowy.
    expect(freeCancelUntil("2027-11-02T08:00:00Z", 2, TZ)).toBe("2027-10-31T22:59:59.999Z");
  });

  it("jeden dzień = do końca dnia przed wydarzeniem; przełom roku; brak daty", () => {
    expect(freeCancelUntil(EVENT.starts_at, 1, TZ)).toBe("2027-05-12T21:59:59.999Z");
    expect(freeCancelUntil("2027-01-02T09:00:00Z", 3, TZ)).toBe("2026-12-30T22:59:59.999Z");
    expect(freeCancelUntil(null, 3, TZ)).toBeNull();
  });
});

describe("treść warunków", () => {
  it("przed terminem", () => {
    const t = getEventTerms(EVENT, BEFORE)!;
    expect(t.notice).toBe(
      "Udział w wydarzeniu jest bezpłatny. Jeśli nie możesz przyjść, odwołaj rezerwację do 10 maja 2027 (włącznie). " +
        "Osoby, które nie odwołają rezerwacji w tym terminie i nie wezmą udziału, zostaną obciążone opłatą 250 zł netto + VAT.",
    );
    expect(t.consent).toBe(
      "Zapoznałem(-am) się z warunkami i akceptuję opłatę 250 zł netto + VAT, jeśli nie odwołam rezerwacji w terminie i nie przyjdę.",
    );
    expect(t.text).toBe(`${t.notice}\n\n${t.consent}`);
    expect(t.deadlinePassed).toBe(false);
  });

  it("ostatnia chwila terminu jeszcze się liczy, następna już nie", () => {
    expect(getEventTerms(EVENT, new Date(UNTIL))!.deadlinePassed).toBe(false);
    expect(getEventTerms(EVENT, new Date(Date.parse(UNTIL) + 1))!.deadlinePassed).toBe(true);
  });

  it("zapis po terminie: tekst nie obiecuje bezpłatnego odwołania", () => {
    const t = getEventTerms(EVENT, AFTER)!;
    expect(t.notice).toContain("Termin bezpłatnego odwołania rezerwacji minął 10 maja 2027.");
    expect(t.notice).not.toContain("włącznie");
    expect(t.consent).toContain("także gdy odwołam rezerwację");
  });

  it("skrót zmienia się z kwotą, terminem i po upływie terminu", () => {
    const base = getEventTerms(EVENT, BEFORE)!.fingerprint;
    expect(getEventTerms(EVENT, new Date("2027-04-02T10:00:00Z"))!.fingerprint).toBe(base);
    expect(getEventTerms({ ...EVENT, no_show_fee_net: 30000 }, BEFORE)!.fingerprint).not.toBe(base);
    expect(getEventTerms({ ...EVENT, free_cancel_days: 5 }, BEFORE)!.fingerprint).not.toBe(base);
    expect(getEventTerms(EVENT, AFTER)!.fingerprint).not.toBe(base);
  });

  it("bez opłaty nie ma warunków", () => {
    expect(getEventTerms({ ...EVENT, no_show_fee_net: null }, BEFORE)).toBeNull();
  });
});

describe("formularz zapisu", () => {
  const form = (patch: Record<string, string | null> = {}) => {
    const values: Record<string, string | null> = {
      [TERMS_FINGERPRINT_FIELD]: getEventTerms(EVENT, BEFORE)!.fingerprint,
      [TERMS_ACCEPTED_FIELD]: "on",
      invoice_type: "person",
      invoice_name: "Anna Nowak",
      invoice_street: "Prosta 1",
      invoice_postal_code: "00-001",
      invoice_city: "Warszawa",
      ...patch,
    };
    const f = new FormData();
    for (const [k, v] of Object.entries(values)) if (v !== null) f.set(k, v);
    return f;
  };
  const parse = (f: FormData, event: Parameters<typeof parseRegistrationTermsForm>[0] = EVENT, now = BEFORE) =>
    parseRegistrationTermsForm(event, f, "anna@example.com", now);

  it("wydarzenie bez ustawień: brak rekordu, pola ignorowane", () => {
    expect(parse(form(), { starts_at: EVENT.starts_at, timezone: TZ })).toEqual({ ok: true, record: null });
  });

  it("komplet: kwota, termin, treść i dane do faktury (bez pola invoice_requested)", () => {
    expect(parse(form())).toMatchObject({
      ok: true,
      record: {
        feeNet: 25000,
        currency: "PLN",
        freeCancelUntil: UNTIL,
        termsText: getEventTerms(EVENT, BEFORE)!.text,
        invoiceData: { type: "person", name: "Anna Nowak", nip: null, email: "anna@example.com" },
      },
    });
  });

  it("zmiana warunków i brak skrótu → aktualne warunki do ponownego przeczytania", () => {
    const changed = { ...EVENT, no_show_fee_net: 30000 };
    expect(parse(form(), changed)).toMatchObject({ ok: false, code: "terms_changed", terms: { feeNet: 30000 } });
    expect(parse(form({ [TERMS_FINGERPRINT_FIELD]: null }))).toMatchObject({ ok: false, code: "terms_changed" });
    expect(parse(form(), EVENT, AFTER)).toMatchObject({ ok: false, code: "terms_changed", terms: { deadlinePassed: true } });
  });

  it("brak zaznaczenia pola", () => {
    expect(parse(form({ [TERMS_ACCEPTED_FIELD]: null }))).toMatchObject({ ok: false, code: "terms_not_accepted" });
  });

  it("dane do faktury: obowiązkowe wymagane, opcjonalne można pominąć, wyłączone nie są zapisywane", () => {
    expect(parse(form({ invoice_name: null }))).toMatchObject({ ok: false, code: "invoice_invalid" });
    const optional = { ...EVENT, registration_invoice: "optional" };
    expect(parse(form({ invoice_name: null }), optional)).toMatchObject({ ok: true, record: { invoiceData: null } });
    expect(parse(form({ invoice_requested: "on" }), optional)).toMatchObject({ ok: true, record: { invoiceData: { name: "Anna Nowak" } } });
    expect(parse(form({ invoice_requested: "on" }), { ...EVENT, registration_invoice: "off" })).toMatchObject({
      ok: true,
      record: { feeNet: 25000, invoiceData: null },
    });
  });

  it("same dane do faktury, bez opłaty", () => {
    expect(parse(form({ [TERMS_FINGERPRINT_FIELD]: null, [TERMS_ACCEPTED_FIELD]: null }), { ...EVENT, no_show_fee_net: null })).toMatchObject({
      ok: true,
      record: { feeNet: null, freeCancelUntil: null, termsText: null, invoiceData: { name: "Anna Nowak" } },
    });
  });
});

describe("odwołanie", () => {
  it("zapisany tekst bez treści pola wyboru", () => {
    expect(acceptedNotice(stored())).toBe(getEventTerms(EVENT, BEFORE)!.notice);
    expect(acceptedNotice(null)).toBeNull();
    expect(acceptedNotice(stored({ fee_net: null }))).toBeNull();
  });

  it("skutek: bez opłaty, w terminie, po terminie", () => {
    expect(cancellationOutcome(null, TZ, BEFORE).kind).toBe("no_fee");
    expect(cancellationOutcome(stored(), TZ, BEFORE)).toMatchObject({ kind: "free", text: expect.stringContaining("10 maja 2027") });
    expect(cancellationOutcome(stored(), TZ, AFTER)).toMatchObject({ kind: "late", text: expect.stringContaining("250 zł netto + VAT") });
  });

  it("podsumowanie po odwołaniu", () => {
    expect(cancelledSummary(true, stored())).toContain("250 zł netto + VAT");
    expect(cancelledSummary(false, stored())).toContain("Nie zapłacisz");
    expect(cancelledSummary(false, null)).toBe("Rezerwacja została odwołana.");
  });

  it("oczekujący na zatwierdzenie: po terminie też bez opłaty i bez słów „w terminie”", () => {
    const pending = stored({ approved_at: null });
    const outcome = cancellationOutcome(pending, TZ, AFTER, true);
    expect(outcome.kind).toBe("free");
    expect(outcome.text).not.toContain("w terminie");
    const summary = cancelledSummary(false, pending, AFTER.toISOString());
    expect(summary).toContain("Nie zapłacisz");
    expect(summary).not.toContain("w terminie");
    expect(summary).toContain("przed zatwierdzeniem");
    expect(cancelledSummary(false, stored(), BEFORE.toISOString())).toContain("w terminie");
  });
});

describe("kogo można obciążyć", () => {
  const person = { status: "approved", checkedInAt: null, cancelledAt: null, terms: stored() };

  it("zatwierdzony bez zameldowania — dopiero po wydarzeniu", () => {
    expect(chargeReason(person, false)).toBeNull();
    expect(chargeReason(person, true)).toBe("no_show");
    expect(chargeReason({ ...person, checkedInAt: "2027-05-13T07:00:00Z" }, true)).toBeNull();
  });

  it("nigdy: oczekujący, odrzucony przez organizatora, bez warunków, odwołanie w terminie", () => {
    expect(chargeReason({ ...person, status: "pending" }, true)).toBeNull();
    expect(chargeReason({ ...person, status: "rejected" }, true)).toBeNull();
    expect(chargeReason({ ...person, status: "rejected", terms: stored({ late_cancel: true }) }, true)).toBeNull();
    expect(chargeReason({ ...person, terms: null }, true)).toBeNull();
    expect(chargeReason({ ...person, terms: stored({ fee_net: null }) }, true)).toBeNull();
    expect(chargeReason({ ...person, terms: stored({ accepted_at: null }) }, true)).toBeNull();
    expect(chargeReason({ ...person, status: "rejected", cancelledAt: "2027-05-01T00:00:00Z" }, true)).toBeNull();
  });

  it("odwołanie po terminie; zwolnienie z opłaty", () => {
    const late = { ...person, status: "rejected", cancelledAt: "2027-05-12T00:00:00Z", terms: stored({ late_cancel: true }) };
    expect(chargeReason(late, true)).toBe("late_cancel");
    expect(isChargeable(late, true)).toBe(true);
    expect(isChargeable({ ...late, terms: stored({ late_cancel: true, fee_waived_at: "2027-05-14T00:00:00Z" }) }, true)).toBe(false);
  });

  it("zatwierdzony po terminie: bez opłaty, chyba że już zapisał się po terminie", () => {
    const late = AFTER.toISOString();
    expect(chargeReason({ ...person, terms: stored({ approved_at: late }) }, true)).toBeNull();
    expect(cancellationOutcome(stored({ approved_at: late }), TZ, AFTER).kind).toBe("free");
    expect(cancelledSummary(false, stored({ approved_at: late }), late)).toBe("Rezerwacja została odwołana. Nie zapłacisz opłaty za nieobecność.");
    // Zapis po terminie: treść warunków mówiła, że bezpłatnego odwołania już nie ma.
    const knew = stored({ accepted_at: late, approved_at: "2027-05-12T10:00:00Z" });
    expect(chargeReason({ ...person, terms: knew }, true)).toBe("no_show");
    expect(cancellationOutcome(knew, TZ, AFTER).kind).toBe("late");
  });

  it("zapis albo zatwierdzenie po wydarzeniu i brak zatwierdzenia: bez opłaty", () => {
    const end = "2027-05-13T15:00:00Z";
    const after = "2027-05-14T09:00:00Z";
    const reason = (patch: Record<string, unknown>) => chargeReason({ ...person, terms: stored(patch) }, true, { starts_at: "2027-05-13T07:00:00Z", ends_at: end });
    expect(reason({})).toBe("no_show");
    expect(reason({ accepted_at: after, approved_at: after })).toBeNull();
    expect(reason({ accepted_at: AFTER.toISOString(), approved_at: after })).toBeNull();
    expect(reason({ approved_at: null })).toBeNull();
  });

  it("zapis po terminie, zatwierdzenie dopiero w trakcie wydarzenia: bez opłaty; zapis na miejscu: opłata", () => {
    const times = { starts_at: "2027-05-13T07:00:00Z", ends_at: "2027-05-13T15:00:00Z" };
    const during = "2027-05-13T12:30:00Z";
    const reason = (patch: Record<string, unknown>) => chargeReason({ ...person, terms: stored(patch) }, true, times);
    expect(reason({ accepted_at: "2027-05-12T10:00:00Z", approved_at: during })).toBeNull();
    expect(reason({ accepted_at: "2027-05-12T10:00:00Z", approved_at: "2027-05-12T12:00:00Z" })).toBe("no_show");
    expect(reason({ accepted_at: during, approved_at: during })).toBe("no_show");
    const lateApproval = stored({ accepted_at: "2027-05-12T10:00:00Z", approved_at: during });
    expect(cancellationOutcome(lateApproval, TZ, new Date("2027-05-13T13:00:00Z"), false, times).kind).toBe("free");
  });

  it("wydarzenie przesunięte przed zaakceptowany termin odwołania: bez opłaty", () => {
    const moved = { starts_at: "2027-05-08T07:00:00Z", ends_at: "2027-05-08T15:00:00Z" };
    expect(chargeReason(person, true, moved)).toBeNull();
    expect(deletionEffect(stored(), { checked_in_at: null }, moved, new Date("2027-05-09T10:00:00Z"))).toBe("none");
  });

  it("jedna osoba raz: ponowny zapis unieważnia odwołanie, z kilku odwołań zostaje ostatnie", () => {
    const row = (id: string, email: string, reason: "no_show" | "late_cancel", cancelledAt: string | null) => ({ id, email, reason, cancelledAt });
    const rows = [
      row("1", "Anna@example.com", "late_cancel", "2027-05-11T10:00:00Z"),
      row("2", "jan@example.com", "late_cancel", "2027-05-11T10:00:00Z"),
      row("3", "JAN@example.com", "late_cancel", "2027-05-12T10:00:00Z"),
      row("4", "ola@example.com", "no_show", null),
    ];
    expect(dedupeCharges(rows, ["anna@example.com", "ola@example.com"]).map((r) => r.id)).toEqual(["3", "4"]);
  });

  it("koniec wydarzenia", () => {
    const e = { status: "published", starts_at: "2027-05-13T07:00:00Z", ends_at: "2027-05-13T15:00:00Z" };
    expect(eventHasEnded(e, new Date("2027-05-13T14:59:59Z"))).toBe(false);
    expect(eventHasEnded(e, new Date("2027-05-13T15:00:00Z"))).toBe(true);
    // Zakończone w panelu przed czasem: liczy się godzina zakończenia.
    const completed = { ...e, status: "completed" };
    expect(eventHasEnded(completed, BEFORE)).toBe(false);
  });
});

describe("usunięcie danych przez uczestnika", () => {
  const event = { status: "published", starts_at: "2027-05-13T07:00:00Z", ends_at: "2027-05-13T15:00:00Z" };
  const effect = (now: Date, patch: Record<string, unknown> = {}, checkedIn: string | null = null) =>
    deletionEffect(stored(patch), { checked_in_at: checkedIn }, event, now);
  const ENDED = new Date("2027-05-14T10:00:00Z");

  it("przed terminem równa się odwołaniu, po terminie i po wydarzeniu wstrzymane", () => {
    expect(effect(BEFORE)).toBe("cancels");
    expect(effect(AFTER)).toBe("blocked");
    expect(effect(ENDED)).toBe("blocked");
  });

  it("nie wstrzymuje: bez opłaty, zameldowany, rozliczony, zwolniony, zatwierdzony po terminie", () => {
    expect(deletionEffect(null, { checked_in_at: null }, event, ENDED)).toBe("none");
    expect(effect(ENDED, { fee_net: null })).toBe("none");
    expect(effect(ENDED, {}, "2027-05-13T07:00:00Z")).toBe("none");
    expect(effect(ENDED, { fee_invoiced_at: "2027-05-14T09:00:00Z" })).toBe("none");
    expect(effect(ENDED, { fee_waived_at: "2027-05-14T09:00:00Z" })).toBe("none");
    expect(effect(AFTER, { approved_at: AFTER.toISOString() })).toBe("cancels");
    // Wydarzenie wycofane z publikacji nie ma listy do obciążenia.
    expect(deletionEffect(stored(), { checked_in_at: null }, { ...event, status: "draft" }, ENDED)).toBe("none");
  });
});

it("isFeeEventOver: tylko wydarzenie z opłatą po zakończeniu", () => {
  const now = new Date("2027-05-14T10:00:00Z");
  expect(isFeeEventOver(EVENT, now)).toBe(true);
  expect(isFeeEventOver(EVENT, BEFORE)).toBe(false);
  expect(isFeeEventOver({ ...EVENT, no_show_fee_net: null }, now)).toBe(false);
});

describe("termsReminder", () => {
  const at = (now: string, freeCancelUntil: string | null = "2027-05-10T21:59:59.999Z") =>
    termsReminder(buildNoShowTerms({ feeNet: 25000, freeCancelUntil, timezone: "Europe/Warsaw" }, new Date(now)));

  it("termin przed, po i bez daty wydarzenia", () => {
    expect(at("2027-05-01T10:00:00Z")).toBe(
      "Opłata za nieobecność: 250 zł netto + VAT. Rezerwację możesz bezpłatnie odwołać do 10 maja 2027 (włącznie).",
    );
    expect(at("2027-05-11T10:00:00Z")).toBe(
      "Opłata za nieobecność: 250 zł netto + VAT. Termin bezpłatnego odwołania rezerwacji minął 10 maja 2027.",
    );
    expect(at("2027-05-01T10:00:00Z", null)).toMatch(/odwołać przed wydarzeniem\.$/);
  });
});
