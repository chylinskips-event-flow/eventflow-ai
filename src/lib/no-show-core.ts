import { formatDate, parseDateTimeLocal, toDateTimeLocalValue } from "@/lib/format";
import { parseInvoiceForm, parseStoredInvoiceData, type InvoiceDataV1 } from "@/lib/invoice-request-core";

// Opłata za nieobecność i dane do faktury przy zapisie — czysta logika (bez bazy, client-safe),
// wspólna dla formularza, akcji rejestracji, maili, strony odwołania i panelu organizatora.
//
// Treść warunków powstaje tylko w buildNoShowTerms: formularz, zapis (terms_text) i podgląd
// w ustawieniach używają tego samego tekstu, a maile i strona odwołania pokazują tekst zapisany.
// Kwoty w groszach netto. Eventro nie pobiera opłaty i nie wystawia faktur.

export const NO_SHOW_FEE_MIN = 100;
export const NO_SHOW_FEE_MAX = 1_000_000;
export const FREE_CANCEL_DAYS_DEFAULT = 3;
/** Od 1: przy 0 termin mijałby po zakończeniu wydarzenia, kiedy rezerwacji nie da się już odwołać. */
export const FREE_CANCEL_DAYS_MIN = 1;
export const FREE_CANCEL_DAYS_MAX = 60;
export const NO_SHOW_CURRENCY = "PLN";

export const REGISTRATION_INVOICE_MODES = ["off", "optional", "required"] as const;
export type RegistrationInvoiceMode = (typeof REGISTRATION_INVOICE_MODES)[number];

/** Nazwy pól formularza zapisu (dane do faktury mają nazwy z parseInvoiceForm: invoice_*). */
export const TERMS_ACCEPTED_FIELD = "no_show_terms_accepted";
export const TERMS_FINGERPRINT_FIELD = "no_show_terms_fingerprint";

// ── Ustawienia wydarzenia ──────────────────────────────────────────────────

/** Kolumny ustawień w events; brak kolumn (migracja niewgrana) = funkcja wyłączona. */
export type NoShowEventFields = {
  no_show_fee_net?: number | null;
  free_cancel_days?: number | null;
  registration_invoice?: string | null;
};

export type NoShowConfig = {
  /** Opłata netto w groszach; null = bez opłaty. */
  feeNet: number | null;
  freeCancelDays: number;
  invoiceMode: RegistrationInvoiceMode;
  /** Zapis idzie przez register_attendee_with_terms (opłata albo dane do faktury). */
  active: boolean;
};

export function parseInvoiceMode(raw: unknown): RegistrationInvoiceMode {
  return raw === "optional" || raw === "required" ? raw : "off";
}

export function getNoShowConfig(event: NoShowEventFields): NoShowConfig {
  const fee = event.no_show_fee_net;
  const days = event.free_cancel_days;
  const feeNet =
    typeof fee === "number" && Number.isInteger(fee) && fee >= NO_SHOW_FEE_MIN && fee <= NO_SHOW_FEE_MAX ? fee : null;
  const invoiceMode = parseInvoiceMode(event.registration_invoice);
  return {
    feeNet,
    freeCancelDays:
      typeof days === "number" && Number.isInteger(days) && days >= FREE_CANCEL_DAYS_MIN && days <= FREE_CANCEL_DAYS_MAX
        ? days
        : FREE_CANCEL_DAYS_DEFAULT,
    invoiceMode,
    active: feeNet !== null || invoiceMode !== "off",
  };
}

/** Czy baza ma kolumny ustawień (wiersz z select *). false = migracja niewgrana. */
export function hasNoShowColumns(event: NoShowEventFields): boolean {
  return event.registration_invoice !== undefined;
}

/** Kwota z pola formularza („250”, „250,50”, „1 500”) → grosze; null = zły format albo poza zakresem. */
export function parseFeeInput(raw: string): number | null {
  const m = /^(\d{1,7})(?:[.,](\d{1,2}))?$/.exec(raw.replace(/\s/g, ""));
  if (!m) return null;
  const grosze = Number(m[1]) * 100 + Number((m[2] ?? "").padEnd(2, "0"));
  return grosze >= NO_SHOW_FEE_MIN && grosze <= NO_SHOW_FEE_MAX ? grosze : null;
}

/** Grosze → wartość pola formularza („250” albo „250,50”). */
export function feeInputValue(grosze: number | null): string {
  if (grosze === null) return "";
  return grosze % 100 === 0 ? String(grosze / 100) : (grosze / 100).toFixed(2).replace(".", ",");
}

/** „250 zł”, „250,50 zł”, „1 500 zł”. */
export function formatFee(grosze: number, currency: string = NO_SHOW_CURRENCY): string {
  const [whole, rest] = (grosze / 100).toFixed(2).split(".");
  const amount = whole.replace(/\B(?=(\d{3})+$)/g, " ") + (rest === "00" ? "" : `,${rest}`);
  return `${amount} ${currency === "PLN" ? "zł" : currency}`;
}

/** „250 zł netto + VAT”. */
export function formatFeeNet(grosze: number, currency: string = NO_SHOW_CURRENCY): string {
  return `${formatFee(grosze, currency)} netto + VAT`;
}

// ── Termin bezpłatnego odwołania ───────────────────────────────────────────

const TZ_FALLBACK = "Europe/Warsaw";

/**
 * Koniec dnia (w strefie wydarzenia), który wypada `days` dni przed dniem rozpoczęcia: dla 13 maja
 * i 3 dni — 10 maja 23:59:59.999. Dni liczone kalendarzowo, więc zmiana czasu nic nie przesuwa.
 */
export function freeCancelUntil(startsAt: string | null, days: number, timeZone: string | null): string | null {
  if (!startsAt || Number.isNaN(Date.parse(startsAt))) return null;
  const tz = timeZone || TZ_FALLBACK;
  const [y, m, d] = toDateTimeLocalValue(startsAt, tz).slice(0, 10).split("-").map(Number);
  const nextDay = new Date(Date.UTC(y, m - 1, d - days + 1)).toISOString().slice(0, 10);
  return new Date(Date.parse(parseDateTimeLocal(`${nextDay}T00:00`, tz)) - 1).toISOString();
}

/**
 * Czy wydarzenie już się skończyło (ten sam warunek co cancel_attendee_registration). Liczy się tylko
 * godzina zakończenia, nie status: wydarzenie zakończone w panelu przed czasem (albo pomyłkowo) nie
 * zabiera uczestnikom możliwości odwołania i nie tworzy listy osób do obciążenia.
 */
export function eventHasEnded(
  event: { starts_at?: string | null; ends_at?: string | null },
  now: Date = new Date(),
): boolean {
  const end = event.ends_at ?? event.starts_at;
  return end ? Date.parse(end) <= now.getTime() : false;
}

/** Zapis przez formularz po zakończeniu wydarzenia z opłatą: osoba od razu byłaby „nieobecna”. */
export function isFeeEventOver(
  event: NoShowEventFields & { starts_at?: string | null; ends_at?: string | null },
  now: Date = new Date(),
): boolean {
  return getNoShowConfig(event).feeNet !== null && eventHasEnded(event, now);
}

// ── Treść warunków ─────────────────────────────────────────────────────────

/** Gotowe do przekazania do komponentu klienckiego (same proste wartości). */
export type NoShowTerms = {
  feeNet: number;
  currency: string;
  /** „250 zł netto + VAT” */
  feeLabel: string;
  freeCancelUntil: string | null;
  /** „10 maja 2027” */
  deadlineLabel: string | null;
  /** Termin bezpłatnego odwołania już minął — tekst mówi o tym wprost. */
  deadlinePassed: boolean;
  /** Informacja nad formularzem. */
  notice: string;
  /** Treść przy polu wyboru. */
  consent: string;
  /** Pełna zaakceptowana treść (terms_text): notice, pusta linia, consent. */
  text: string;
  /** Skrót treści: formularz odsyła go w TERMS_FINGERPRINT_FIELD. */
  fingerprint: string;
};

const TEXT_SEPARATOR = "\n\n";

/** Skrót (cyrb53) — wykrywa zmianę treści między wyświetleniem a wysłaniem, nie służy do ochrony. */
function fingerprintOf(value: string): string {
  let h1 = 0xdeadbeef;
  let h2 = 0x41c6ce57;
  for (let i = 0; i < value.length; i++) {
    const c = value.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 2654435761);
    h2 = Math.imul(h2 ^ c, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(36);
}

/** Jedyne miejsce, w którym powstaje treść warunków. `now` decyduje, czy termin już minął. */
export function buildNoShowTerms(
  p: { feeNet: number; currency?: string; freeCancelUntil: string | null; timezone: string | null },
  now: Date = new Date(),
): NoShowTerms {
  const currency = p.currency ?? NO_SHOW_CURRENCY;
  const feeLabel = formatFeeNet(p.feeNet, currency);
  const deadlineLabel = formatDate(p.freeCancelUntil, p.timezone || TZ_FALLBACK);
  const deadlinePassed = p.freeCancelUntil !== null && now.getTime() > Date.parse(p.freeCancelUntil);

  let notice: string;
  let consent: string;
  if (deadlinePassed) {
    notice =
      `Udział w wydarzeniu jest bezpłatny. Termin bezpłatnego odwołania rezerwacji minął ${deadlineLabel}. ` +
      `Osoby, które nie wezmą udziału, także po odwołaniu rezerwacji, zostaną obciążone opłatą ${feeLabel}.`;
    consent = `Zapoznałem(-am) się z warunkami i akceptuję opłatę ${feeLabel}, jeśli nie przyjdę, także gdy odwołam rezerwację.`;
  } else {
    notice = deadlineLabel
      ? `Udział w wydarzeniu jest bezpłatny. Jeśli nie możesz przyjść, odwołaj rezerwację do ${deadlineLabel} (włącznie). ` +
        `Osoby, które nie odwołają rezerwacji w tym terminie i nie wezmą udziału, zostaną obciążone opłatą ${feeLabel}.`
      : `Udział w wydarzeniu jest bezpłatny. Jeśli nie możesz przyjść, odwołaj rezerwację przed wydarzeniem. ` +
        `Osoby, które nie odwołają rezerwacji i nie wezmą udziału, zostaną obciążone opłatą ${feeLabel}.`;
    consent = `Zapoznałem(-am) się z warunkami i akceptuję opłatę ${feeLabel}, jeśli nie odwołam rezerwacji w terminie i nie przyjdę.`;
  }
  const text = notice + TEXT_SEPARATOR + consent;
  return {
    feeNet: p.feeNet,
    currency,
    feeLabel,
    freeCancelUntil: p.freeCancelUntil,
    deadlineLabel,
    deadlinePassed,
    notice,
    consent,
    text,
    fingerprint: fingerprintOf([p.feeNet, currency, p.freeCancelUntil ?? "", text].join("|")),
  };
}

/** Warunki dla osoby zapisującej się teraz; null = wydarzenie bez opłaty. */
export function getEventTerms(
  event: NoShowEventFields & { starts_at: string | null; timezone: string | null },
  now: Date = new Date(),
): NoShowTerms | null {
  const config = getNoShowConfig(event);
  if (config.feeNet === null) return null;
  return buildNoShowTerms(
    {
      feeNet: config.feeNet,
      freeCancelUntil: freeCancelUntil(event.starts_at, config.freeCancelDays, event.timezone),
      timezone: event.timezone,
    },
    now,
  );
}

/** Krótkie przypomnienie warunków: przy przycisku zapisu i na stronach z podziękowaniem. */
export function termsReminder(terms: NoShowTerms): string {
  if (terms.deadlinePassed) {
    return `Opłata za nieobecność: ${terms.feeLabel}. Termin bezpłatnego odwołania rezerwacji minął ${terms.deadlineLabel}.`;
  }
  const until = terms.deadlineLabel ? `do ${terms.deadlineLabel} (włącznie)` : "przed wydarzeniem";
  return `Opłata za nieobecność: ${terms.feeLabel}. Rezerwację możesz bezpłatnie odwołać ${until}.`;
}

/** Dla osób czekających na zatwierdzenie: strony z podziękowaniem i mail o oczekiwaniu. */
export const PENDING_NO_FEE_NOTE =
  "Opłata dotyczy tylko zatwierdzonych zgłoszeń. Dopóki organizator nie zatwierdzi Twojego, możesz je odwołać bezpłatnie.";

// ── Formularz zapisu (walidacja po stronie serwera) ────────────────────────

/** Dane do zapisania razem z uczestnikiem (register_attendee_with_terms). */
export type RegistrationTermsRecord = {
  feeNet: number | null;
  currency: string;
  freeCancelUntil: string | null;
  termsText: string | null;
  invoiceData: InvoiceDataV1 | null;
};

export type RegistrationTermsError = "terms_changed" | "terms_not_accepted" | "invoice_invalid";

export type RegistrationTermsResult =
  /** record null = wydarzenie bez opłaty i danych do faktury: dotychczasowy zapis bez zmian. */
  | { ok: true; record: RegistrationTermsRecord | null }
  /** terms = aktualne warunki do ponownego pokazania (null, gdy wydarzenie jest bez opłaty). */
  | { ok: false; code: RegistrationTermsError; message: string; terms: NoShowTerms | null };

export const TERMS_CHANGED_MESSAGE =
  "Warunki udziału zmieniły się od otwarcia formularza. Przeczytaj aktualne warunki i zaakceptuj je ponownie.";
export const TERMS_NOT_ACCEPTED_MESSAGE =
  "Zaakceptuj warunki dotyczące opłaty za nieobecność, żeby się zarejestrować.";

/**
 * Warunki i dane do faktury z formularza zapisu. `event` musi pochodzić ze świeżego odczytu.
 * Kolejność: zmiana warunków → akceptacja → dane do faktury.
 */
export function parseRegistrationTermsForm(
  event: NoShowEventFields & { starts_at: string | null; timezone: string | null },
  form: { get(name: string): FormDataEntryValue | null },
  attendeeEmail: string,
  now: Date = new Date(),
): RegistrationTermsResult {
  const config = getNoShowConfig(event);
  if (!config.active) return { ok: true, record: null };
  const terms = getEventTerms(event, now);

  if (terms) {
    if (form.get(TERMS_FINGERPRINT_FIELD) !== terms.fingerprint) {
      return { ok: false, code: "terms_changed", message: TERMS_CHANGED_MESSAGE, terms };
    }
    const accepted = form.get(TERMS_ACCEPTED_FIELD);
    if (accepted !== "on" && accepted !== "1") {
      return { ok: false, code: "terms_not_accepted", message: TERMS_NOT_ACCEPTED_MESSAGE, terms };
    }
  }

  let invoiceData: InvoiceDataV1 | null = null;
  if (config.invoiceMode !== "off") {
    const required = config.invoiceMode === "required";
    // Obowiązkowe dane: nie polegamy na polu invoice_requested z formularza.
    const getter = { get: (name: string) => (required && name === "invoice_requested" ? "on" : form.get(name)) };
    const parsed = parseInvoiceForm(getter, attendeeEmail, now);
    if (!parsed.ok) return { ok: false, code: "invoice_invalid", message: parsed.message, terms };
    invoiceData = parsed.data;
  }

  return {
    ok: true,
    record: {
      feeNet: terms?.feeNet ?? null,
      currency: terms?.currency ?? NO_SHOW_CURRENCY,
      freeCancelUntil: terms?.freeCancelUntil ?? null,
      termsText: terms?.text ?? null,
      invoiceData,
    },
  };
}

// ── Zapisane warunki uczestnika ────────────────────────────────────────────

/** Wiersz attendee_registration_terms w postaci aplikacji. */
export type StoredRegistrationTerms = {
  attendeeId: string;
  eventId: string;
  feeNet: number | null;
  currency: string;
  freeCancelUntil: string | null;
  termsText: string | null;
  acceptedAt: string | null;
  /** Ostatnie zatwierdzenie zgłoszenia; null = nigdy nie zatwierdzone. */
  approvedAt: string | null;
  invoiceData: InvoiceDataV1 | null;
  lateCancel: boolean;
  feeWaivedAt: string | null;
  feeInvoicedAt: string | null;
};

const strOrNull = (v: unknown): string | null => (typeof v === "string" && v ? v : null);

export function parseStoredTerms(raw: unknown): StoredRegistrationTerms | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const r = raw as Record<string, unknown>;
  const attendeeId = strOrNull(r.attendee_id);
  const eventId = strOrNull(r.event_id);
  if (!attendeeId || !eventId) return null;
  return {
    attendeeId,
    eventId,
    feeNet: typeof r.fee_net === "number" && r.fee_net > 0 ? r.fee_net : null,
    currency: strOrNull(r.currency) ?? NO_SHOW_CURRENCY,
    freeCancelUntil: strOrNull(r.free_cancel_until),
    termsText: strOrNull(r.terms_text),
    acceptedAt: strOrNull(r.accepted_at),
    approvedAt: strOrNull(r.approved_at),
    invoiceData: parseStoredInvoiceData(r.invoice_data),
    lateCancel: r.late_cancel === true,
    feeWaivedAt: strOrNull(r.fee_waived_at),
    feeInvoicedAt: strOrNull(r.fee_invoiced_at),
  };
}

/** Warunki, które ta osoba zaakceptowała (bez treści pola wyboru) — do maili i strony odwołania. */
export function acceptedNotice(terms: StoredRegistrationTerms | null): string | null {
  if (!terms || terms.feeNet === null || !terms.termsText) return null;
  return terms.termsText.split(TEXT_SEPARATOR)[0];
}

/** Godziny wydarzenia potrzebne do oceny opłaty (aktualne, nie z chwili zapisu). */
export type EventTimes = { starts_at?: string | null; ends_at?: string | null };

/**
 * Czy zaakceptowana opłata obowiązuje tę osobę. Nie obowiązuje, gdy:
 * - zgłoszenie nie było zatwierdzone,
 * - zapis albo zatwierdzenie przypadło po wydarzeniu,
 * - organizator zatwierdził zgłoszenie dopiero po rozpoczęciu wydarzenia,
 * - osoba zapisała się przed terminem bezpłatnego odwołania, a zatwierdzono ją po nim,
 * - wydarzenie przesunięto tak, że skończyło się przed terminem odwołania, który osoba zaakceptowała.
 * Ten sam warunek co w cancel_attendee_registration.
 */
export function feeBinds(terms: StoredRegistrationTerms | null, event: EventTimes | null = null): boolean {
  if (!terms || terms.feeNet === null || !terms.acceptedAt || !terms.approvedAt) return false;
  const accepted = Date.parse(terms.acceptedAt);
  const approved = Date.parse(terms.approvedAt);
  const endsAt = event?.ends_at ?? event?.starts_at;
  if (endsAt && Math.max(accepted, approved) >= Date.parse(endsAt)) return false;
  // Zatwierdzenie automatyczne przy zapisie ma tę samą chwilę co akceptacja, więc zapisu na miejscu to nie dotyczy.
  if (event?.starts_at && approved > accepted && approved >= Date.parse(event.starts_at)) return false;
  if (!terms.freeCancelUntil) return true;
  const until = Date.parse(terms.freeCancelUntil);
  if (endsAt && until >= Date.parse(endsAt)) return false;
  return approved <= until || accepted > until;
}

const isPast = (iso: string | null, now: Date): boolean => iso !== null && now.getTime() > Date.parse(iso);

const APPROVED_LATE_TEXT =
  "Organizator zatwierdził Twoje zgłoszenie po terminie bezpłatnego odwołania, więc opłata za nieobecność Cię nie dotyczy.";

function lateCancelText(terms: StoredRegistrationTerms & { feeNet: number }, timezone: string | null): string {
  return (
    `Termin bezpłatnego odwołania rezerwacji minął ${formatDate(terms.freeCancelUntil, timezone || TZ_FALLBACK)}. ` +
    `Nadal możesz odwołać rezerwację i zwolnić miejsce, ale organizator może obciążyć Cię opłatą ` +
    `${formatFeeNet(terms.feeNet, terms.currency)}.`
  );
}

/**
 * Informacja o opłacie w mailu z biletem i o oczekiwaniu: zaakceptowana treść uzupełniona o to, co
 * zmieniło się od zapisu (mail może wyjść po terminie). null = osoba bez opłaty.
 */
export function mailNotice(
  terms: StoredRegistrationTerms | null,
  timezone: string | null,
  pending: boolean,
  now: Date = new Date(),
  event: EventTimes | null = null,
): string | null {
  const accepted = acceptedNotice(terms);
  if (!terms || terms.feeNet === null || !accepted) return null;
  if (pending) return `${accepted} ${PENDING_NO_FEE_NOTE}`;
  if (!isPast(terms.freeCancelUntil, now)) return accepted;
  if (!feeBinds(terms, event)) return `${APPROVED_LATE_TEXT} Jeśli nie możesz przyjść, odwołaj rezerwację, żeby zwolnić miejsce.`;
  // Zapis po terminie: zaakceptowana treść już o tym mówi.
  const knewItPassed = terms.acceptedAt !== null && isPast(terms.freeCancelUntil, new Date(terms.acceptedAt));
  if (knewItPassed) return accepted;
  return `${accepted} ${lateCancelText({ ...terms, feeNet: terms.feeNet }, timezone)}`;
}

/** none = opłata nie ma znaczenia, cancels = usunięcie danych zwalnia rezerwację, blocked = opłata do rozliczenia. */
export type DeletionEffect = "none" | "cancels" | "blocked";

/**
 * Skutek samodzielnego usunięcia danych przez zatwierdzonego uczestnika. Usunięcie kasuje też warunki
 * i dane do faktury, więc po terminie odwołania (i po wydarzeniu) nierozliczona opłata je wstrzymuje.
 */
export function deletionEffect(
  terms: StoredRegistrationTerms | null,
  attendee: { checked_in_at: string | null },
  event: { status?: string | null; starts_at: string | null; ends_at: string | null },
  now: Date = new Date(),
): DeletionEffect {
  if (!terms || terms.feeNet === null || attendee.checked_in_at) return "none";
  const ended = eventHasEnded(event, now);
  const settled = Boolean(terms.feeWaivedAt || terms.feeInvoicedAt);
  const due = ended || isPast(terms.freeCancelUntil, now);
  // Szkic (cofnięta publikacja) nie ma listy do obciążenia, więc nie ma też czego rozliczać.
  if (due && !settled && event.status !== "draft" && feeBinds(terms, event)) return "blocked";
  return ended ? "none" : "cancels";
}

export type CancellationOutcome = {
  /** no_fee = osoba bez opłaty, free = w terminie, late = po terminie (możliwa opłata). */
  kind: "no_fee" | "free" | "late";
  /** Skutek odwołania teraz, do pokazania przed potwierdzeniem. */
  text: string;
};

/**
 * Co oznacza odwołanie rezerwacji w tej chwili (o wyniku i tak rozstrzyga baza). `pending` = zgłoszenie
 * czeka na decyzję organizatora: takich osób opłata nie dotyczy, także po terminie.
 */
export function cancellationOutcome(
  terms: StoredRegistrationTerms | null,
  timezone: string | null,
  now: Date = new Date(),
  pending = false,
  event: EventTimes | null = null,
): CancellationOutcome {
  if (!terms || terms.feeNet === null) return { kind: "no_fee", text: "Odwołanie rezerwacji jest bezpłatne." };
  if (pending) {
    return {
      kind: "free",
      text: "Organizator nie zatwierdził jeszcze Twojego zgłoszenia, więc nie zapłacisz opłaty za nieobecność.",
    };
  }
  if (isPast(terms.freeCancelUntil, now)) {
    return feeBinds(terms, event)
      ? { kind: "late", text: lateCancelText({ ...terms, feeNet: terms.feeNet }, timezone) }
      : { kind: "free", text: APPROVED_LATE_TEXT };
  }
  const label = formatDate(terms.freeCancelUntil, timezone || TZ_FALLBACK);
  return {
    kind: "free",
    text: label
      ? `Odwołujesz rezerwację w terminie (do ${label} włącznie), więc nie zapłacisz opłaty za nieobecność.`
      : "Odwołujesz rezerwację przed wydarzeniem, więc nie zapłacisz opłaty za nieobecność.",
  };
}

/**
 * Skutek już dokonanego odwołania — potwierdzenie na stronie i w mailu. Odwołanie po terminie, ale bez
 * opłaty (late = false) to zgłoszenie niezatwierdzone albo zatwierdzone dopiero po terminie.
 */
export function cancelledSummary(
  late: boolean,
  terms: StoredRegistrationTerms | null,
  cancelledAt: string | null = null,
): string {
  if (late && terms && terms.feeNet !== null) {
    return (
      `Rezerwacja została odwołana po terminie bezpłatnego odwołania. Organizator może obciążyć Cię opłatą ` +
      `${formatFeeNet(terms.feeNet, terms.currency)}.`
    );
  }
  if (terms?.freeCancelUntil && cancelledAt && Date.parse(cancelledAt) > Date.parse(terms.freeCancelUntil)) {
    return terms.approvedAt
      ? "Rezerwacja została odwołana. Nie zapłacisz opłaty za nieobecność."
      : "Zgłoszenie zostało odwołane przed zatwierdzeniem. Nie zapłacisz opłaty za nieobecność.";
  }
  return terms && terms.feeNet !== null
    ? "Rezerwacja została odwołana w terminie. Nie zapłacisz opłaty za nieobecność."
    : "Rezerwacja została odwołana.";
}

// ── Kogo można obciążyć ────────────────────────────────────────────────────

export type ChargeReason = "no_show" | "late_cancel";

export type ChargeCandidate = {
  status: string;
  checkedInAt: string | null;
  cancelledAt: string | null;
  terms: StoredRegistrationTerms | null;
};

/**
 * Powód obciążenia albo null. Tylko osoby, które zaakceptowały opłatę, i dopiero po wydarzeniu:
 * zatwierdzone bez zameldowania albo z rezerwacją odwołaną po terminie. Oczekujący i odrzuceni
 * przez organizatora — nigdy, tak samo zapisani albo zatwierdzeni za późno (feeBinds). Zwolnienie
 * z opłaty sprawdza isChargeable.
 */
export function chargeReason(
  c: ChargeCandidate,
  eventEnded: boolean,
  event: EventTimes | null = null,
): ChargeReason | null {
  if (!eventEnded || !c.terms || c.checkedInAt || !feeBinds(c.terms, event)) return null;
  if (c.status === "approved") return "no_show";
  if (c.status === "rejected" && c.cancelledAt && c.terms.lateCancel) return "late_cancel";
  return null;
}

export function isChargeable(c: ChargeCandidate, eventEnded: boolean): boolean {
  return chargeReason(c, eventEnded) !== null && !c.terms?.feeWaivedAt;
}

const emailKey = (email: string | null): string => (email ?? "").trim().toLowerCase();

/**
 * Jedna osoba = najwyżej jedna pozycja: odwołanie po terminie nie liczy się, gdy ten sam adres zapisał
 * się ponownie (decyduje aktywny zapis), a z kilku odwołań zostaje ostatnie.
 * `activeEmails` — adresy zatwierdzonych uczestników wydarzenia.
 */
export function dedupeCharges<T extends { email: string | null; reason: ChargeReason; cancelledAt: string | null }>(
  rows: T[],
  activeEmails: Iterable<string | null>,
): T[] {
  const active = new Set([...activeEmails].map(emailKey));
  const latest = new Map<string, T>();
  for (const r of rows) {
    const key = emailKey(r.email);
    if (r.reason !== "late_cancel" || !key) continue;
    const prev = latest.get(key);
    if (!prev || Date.parse(r.cancelledAt ?? "") > Date.parse(prev.cancelledAt ?? "")) latest.set(key, r);
  }
  return rows.filter((r) => {
    const key = emailKey(r.email);
    return r.reason !== "late_cancel" || !key || (!active.has(key) && latest.get(key) === r);
  });
}
