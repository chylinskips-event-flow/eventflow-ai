// Dane uczestnika: które pola profilu organizator ustawia jako obowiązkowe. Czysta logika, client-safe.
// Imię, nazwisko i e-mail są wymagane zawsze; poniższe pola — gdy organizator je zaznaczy.

export const OPTIONAL_ATTENDEE_FIELDS = ["company", "job_title", "industry", "interests", "goal"] as const;
export type AttendeeField = (typeof OPTIONAL_ATTENDEE_FIELDS)[number];

export const ATTENDEE_FIELD_LABELS: Record<AttendeeField, string> = {
  company: "Firma",
  job_title: "Stanowisko",
  industry: "Branża",
  interests: "Zainteresowania",
  goal: "Cel udziału",
};

/** Wartość z bazy (albo brak kolumny przed migracją) → lista znanych pól, bez powtórzeń. */
export function parseRequiredFields(raw: unknown): AttendeeField[] {
  if (!Array.isArray(raw)) return [];
  return OPTIONAL_ATTENDEE_FIELDS.filter((f) => raw.includes(f));
}

/** Pola zaznaczone w formularzu ustawień (checkboxy required_field). */
export function requiredFieldsFromForm(form: FormData): AttendeeField[] {
  return parseRequiredFields(form.getAll("required_field"));
}

/** Brakujące obowiązkowe pola w danych uczestnika (komunikat wskazuje pierwsze). */
export function missingRequiredFields(
  required: AttendeeField[],
  values: { company?: unknown; job_title?: unknown; industry?: unknown; interests?: unknown; goal?: unknown },
): AttendeeField[] {
  return required.filter((f) => {
    const v = values[f];
    if (f === "interests") return !Array.isArray(v) || v.length === 0;
    return typeof v !== "string" || !v.trim();
  });
}

export function missingFieldMessage(missing: AttendeeField[]): string | null {
  if (missing.length === 0) return null;
  const f = missing[0];
  return f === "interests" ? "Wybierz co najmniej jedno zainteresowanie." : `Uzupełnij pole: ${ATTENDEE_FIELD_LABELS[f]}.`;
}

/** Opis danych, które organizator (i partnerzy przy wymianie kontaktu) dostaje o każdym uczestniku. */
export function collectedDataSummary(required: AttendeeField[]): string {
  const always = ["imię", "nazwisko", "e-mail"];
  const extra = required.map((f) => ATTENDEE_FIELD_LABELS[f].toLowerCase());
  return [...always, ...extra].join(", ");
}

export type BadgeAvatar = "zdjecie_lub_inicjaly" | "zdjecie" | "brak";
export const BADGE_AVATAR_LABELS: Record<BadgeAvatar, string> = {
  zdjecie_lub_inicjaly: "Zdjęcie, a bez zdjęcia inicjały",
  zdjecie: "Tylko zdjęcie (bez inicjałów)",
  brak: "Bez zdjęcia i inicjałów",
};
export function parseBadgeAvatar(raw: unknown): BadgeAvatar {
  return raw === "zdjecie" || raw === "brak" ? raw : "zdjecie_lub_inicjaly";
}
