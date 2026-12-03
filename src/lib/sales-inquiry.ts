// Zapytania ze strony /kontakt — walidacja i treść (bez I/O). Zapis i wysyłka: app/kontakt/actions.ts.

export const INQUIRY_NEEDS = [
  { value: "white_label", label: "Własna marka (white-label)" },
  { value: "custom_domain", label: "Własna domena" },
  { value: "multi_edition", label: "Serie i kolejne edycje" },
  { value: "api", label: "Integracja przez API" },
  { value: "sso", label: "Logowanie firmowe (SSO)" },
  { value: "invoice", label: "Umowa i faktura" },
  { value: "onboarding", label: "Pomoc przy wdrożeniu" },
] as const;

export const INQUIRY_ATTENDEES = ["do 300", "300–1000", "1000–3000", "ponad 3000"] as const;
export const INQUIRY_EVENTS = ["1", "2–5", "6–20", "ponad 20"] as const;

/** Maks. zgłoszeń z jednego adresu IP na godzinę. */
export const INQUIRY_RATE_LIMIT = 5;

export type InquiryInput = {
  plan_key: string | null;
  name: string;
  email: string;
  company: string;
  phone: string | null;
  attendees: string | null;
  events_per_year: string | null;
  needs: string[];
  message: string | null;
};

export type InquiryParse = { ok: true; data: InquiryInput } | { ok: false; error: string; field?: string };

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function str(form: FormData, key: string, max: number): string | null {
  const v = form.get(key);
  if (typeof v !== "string") return null;
  const t = v.trim().slice(0, max);
  return t || null;
}

export function parseInquiry(form: FormData, knownPlans: string[]): InquiryParse {
  const name = str(form, "name", 120);
  const email = str(form, "email", 200);
  const company = str(form, "company", 200);
  if (!name) return { ok: false, error: "Podaj imię i nazwisko.", field: "name" };
  if (!email || !EMAIL.test(email)) return { ok: false, error: "Podaj poprawny adres e-mail.", field: "email" };
  if (!company) return { ok: false, error: "Podaj nazwę firmy lub organizacji.", field: "company" };
  if (form.get("consent") !== "on") {
    return { ok: false, error: "Potrzebujemy zgody na kontakt w sprawie zapytania.", field: "consent" };
  }

  const plan = str(form, "plan", 50);
  const attendees = str(form, "attendees", 40);
  const events = str(form, "events_per_year", 40);
  const allowedNeeds = new Set<string>(INQUIRY_NEEDS.map((n) => n.value));
  const needs = [...new Set(form.getAll("needs").filter((v): v is string => typeof v === "string" && allowedNeeds.has(v)))];

  return {
    ok: true,
    data: {
      plan_key: plan && knownPlans.includes(plan) ? plan : null,
      name,
      email: email.toLowerCase(),
      company,
      phone: str(form, "phone", 40),
      attendees: attendees && (INQUIRY_ATTENDEES as readonly string[]).includes(attendees) ? attendees : null,
      events_per_year: events && (INQUIRY_EVENTS as readonly string[]).includes(events) ? events : null,
      needs,
      message: str(form, "message", 3000),
    },
  };
}

/** Pole-pułapka dla botów (ukryte dla ludzi). Wypełnione = cicho udajemy sukces. */
export function isHoneypotFilled(form: FormData): boolean {
  const v = form.get("website");
  return typeof v === "string" && v.trim() !== "";
}

export function needLabel(value: string): string {
  return INQUIRY_NEEDS.find((n) => n.value === value)?.label ?? value;
}

/** Zamknięte zapytania usuwamy automatycznie po tylu miesiącach od zamknięcia (polityka prywatności §7). */
export const INQUIRY_RETENTION_MONTHS = 12;

/** Data, od której zamknięte zapytanie podlega usunięciu (zamknięcie + 12 miesięcy). */
export function inquiryDeleteAfter(closedAt: string | Date): Date {
  const d = new Date(closedAt);
  d.setUTCMonth(d.getUTCMonth() + INQUIRY_RETENTION_MONTHS);
  return d;
}

/** Granica dla zadania nocnego: zamknięte przed tą datą są usuwane. */
export function inquiryRetentionCutoff(now: Date = new Date()): Date {
  const d = new Date(now);
  d.setUTCMonth(d.getUTCMonth() - INQUIRY_RETENTION_MONTHS);
  return d;
}
