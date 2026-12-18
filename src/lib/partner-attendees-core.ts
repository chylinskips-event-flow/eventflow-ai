// Bilety partnera — czysta logika (bez I/O, client-safe): walidacja formularza, limit osób,
// komunikaty dla partnera i organizatora, ograniczenie ponownej wysyłki biletu.
import { normalizeEmail } from "@/lib/partner-portal-core";

/** Górna granica limitu osób partnera (CHECK w bazie, jak limit importu gości). */
export const PARTNER_ATTENDEE_QUOTA_MAX = 1000;
/** Najwięcej osób z jednej wklejonej listy (każda to osobny zapis i mail z biletem). */
export const PARTNER_ATTENDEE_BULK_MAX = 100;
/** Ponowny bilet tej samej osobie najwcześniej po tylu minutach od poprzedniej wysyłki. */
export const PARTNER_TICKET_RESEND_COOLDOWN_MIN = 10;
/** Najwięcej maili z biletem partnera na ten sam adres w wydarzeniu w ciągu doby (dodanie + ponowienia). */
export const PARTNER_TICKET_PER_RECIPIENT_DAILY = 3;
/** Dolna granica dziennego limitu maili jednego partnera (niezależnie od małego limitu osób). */
const PARTNER_TICKET_DAILY_MIN = 20;
const NAME_MAX = 100;

export type PartnerAttendeeInput = { firstName: string; lastName: string; email: string };

export type PartnerAttendeeView = {
  id: string;
  first_name: string | null;
  last_name: string | null;
  email: string | null;
  checked_in_at: string | null;
  ticket_sent_at: string | null;
  created_at: string;
};

/** Wynik add_partner_attendee (migracja 20261231140000). */
export type AddPartnerAttendeeResult =
  | "added"
  | "already_yours"
  | "unavailable"
  | "quota"
  | "plan_limit"
  | "not_found";

export const PARTNER_ATTENDEE_MESSAGES = {
  added: "Dodano. Bilet z kodem QR wyślemy na podany adres.",
  already_yours: "Ta osoba jest już na Twojej liście.",
  // Neutralnie: partner nie może się dowiedzieć, czy adres jest zapisany na wydarzenie inną drogą.
  unavailable: "Tej osoby nie można dodać. Jeśli jest już zapisana na wydarzenie, ma swój bilet.",
  quota: "Wykorzystano wszystkie miejsca przydzielone przez organizatora.",
  plan_limit: "Nie można dodać osoby: wydarzenie osiągnęło limit uczestników. Skontaktuj się z organizatorem.",
  not_found: "Brak dostępu. Zaloguj się ponownie albo poproś organizatora o zaproszenie.",
  no_quota: "Organizator nie przydzielił Ci jeszcze miejsc na bilety partnera.",
  unavailable_feature: "Bilety partnera nie są jeszcze dostępne w tym wydarzeniu. Spróbuj później.",
  error: "Nie udało się dodać osoby. Spróbuj ponownie.",
} as const;

function cleanName(raw: unknown): string {
  return typeof raw === "string" ? raw.trim().replace(/\s+/g, " ").slice(0, NAME_MAX) : "";
}

/** Formularz „Dodaj osobę”: imię, nazwisko i poprawny e-mail są wymagane. */
export function parsePartnerAttendeeForm(
  get: (key: string) => unknown,
): { ok: true; value: PartnerAttendeeInput } | { ok: false; error: string } {
  const firstName = cleanName(get("first_name"));
  const lastName = cleanName(get("last_name"));
  const rawEmail = get("email");
  if (!firstName || !lastName) return { ok: false, error: "Podaj imię i nazwisko." };
  const email = normalizeEmail(rawEmail);
  if (!email) return { ok: false, error: "Podaj poprawny adres e-mail." };
  return { ok: true, value: { firstName, lastName, email } };
}

/** Limit ustawiany przez organizatora: liczba całkowita 0–1000; null = nieprawidłowa wartość. */
export function parseAttendeeQuota(raw: unknown): number | null {
  const text = typeof raw === "string" ? raw.trim() : typeof raw === "number" ? String(raw) : "";
  if (!/^\d{1,4}$/.test(text)) return null;
  const value = Number(text);
  return value <= PARTNER_ATTENDEE_QUOTA_MAX ? value : null;
}

/** Wolne miejsca partnera (nigdy ujemne — organizator mógł zmniejszyć limit poniżej liczby osób). */
export function remainingSlots(quota: number, used: number): number {
  return Math.max(0, quota - used);
}

/** „3 z 10” — licznik w panelu partnera i organizatora. */
export function quotaLabel(quota: number, used: number): string {
  return `${used} z ${quota}`;
}

/**
 * Dzienny limit maili z biletem JEDNEGO partnera: 2 × limit osób (każdej osobie bilet i jedno
 * ponowienie), co najmniej PARTNER_TICKET_DAILY_MIN. Wspólny limit organizacji (partner_ticket_emails)
 * obowiązuje niezależnie — jeden partner nie wyczerpie go innym, a pętla „dodaj–usuń” nie zasypie
 * nikogo mailami.
 */
export function partnerTicketDailyLimit(quota: number): number {
  return Math.max(PARTNER_TICKET_DAILY_MIN, Math.max(0, Math.floor(quota)) * 2);
}

/**
 * Napis o bilecie przy osobie partnera. Brak ticket_sent_at nie znaczy „w drodze”: wysyłka mogła
 * nie trafić do kolejki (dzienny limit maili) albo się nie udać — stąd neutralny tekst z podpowiedzią.
 */
export function ticketStatusText(sentLabel: string | null, audience: "partner" | "organizer"): string {
  if (sentLabel) return `Bilet wysłany: ${sentLabel}`;
  return audience === "partner"
    ? "Bilet jeszcze nie dotarł — w razie potrzeby wyślij go ponownie (ikona koperty)."
    : "Bilet jeszcze niewysłany — w razie potrzeby wyślij go z listy uczestników.";
}

/** Czy można już wysłać bilet ponownie (ostatnia wysyłka dawniej niż cooldown). */
export function canResendTicket(ticketSentAt: string | null, now: number): boolean {
  if (!ticketSentAt) return true;
  const sent = Date.parse(ticketSentAt);
  if (Number.isNaN(sent)) return true;
  return now - sent >= PARTNER_TICKET_RESEND_COOLDOWN_MIN * 60_000;
}

/** Odczyt wyniku RPC (jsonb) — nieznany kształt traktujemy jak błąd. */
export function readAddResult(data: unknown): { result: AddPartnerAttendeeResult; attendeeId: string | null } | null {
  if (!data || typeof data !== "object") return null;
  const r = (data as { result?: unknown }).result;
  const id = (data as { attendee_id?: unknown }).attendee_id;
  const known: AddPartnerAttendeeResult[] = ["added", "already_yours", "unavailable", "quota", "plan_limit", "not_found"];
  if (typeof r !== "string" || !known.includes(r as AddPartnerAttendeeResult)) return null;
  return { result: r as AddPartnerAttendeeResult, attendeeId: typeof id === "string" ? id : null };
}

/** Brak kolumny / tabeli / funkcji z migracji 20261231140000 (stara baza). */
export function isMissingPartnerAttendeesSchema(error: { code?: string | null } | null | undefined): boolean {
  const code = error?.code;
  return (
    code === "42703" ||
    code === "42883" ||
    code === "PGRST202" ||
    code === "PGRST204" ||
    code === "42P01" ||
    code === "PGRST205"
  );
}
