import { parseRequiredFields, type AttendeeField } from "@/lib/attendee-fields";
import { getRegistrationUnavailableReason, type Event } from "@/lib/events";
import { isGusBirEnabled } from "@/lib/gus-bir";
import { getEventTerms, getNoShowConfig, isFeeEventOver, type NoShowTerms, type RegistrationInvoiceMode } from "@/lib/no-show-core";

/**
 * Formularz zapisu w przeglądarce dostaje tylko potrzebne pola wydarzenia — nigdy cały rekord
 * (events ma kolumny-sekrety, np. reception_token, które nie mogą trafić do strony publicznej).
 */
export type RegisterFormEvent = {
  id: string;
  slug: string;
  name: string;
  requiredFields: AttendeeField[];
  /** Warunki opłaty za nieobecność; null = wydarzenie bez opłaty. */
  terms: NoShowTerms | null;
  invoiceMode: RegistrationInvoiceMode;
  /** Przycisk „Pobierz dane z GUS” przy NIP-ie. */
  gusLookupEnabled: boolean;
};

export const EVENT_OVER_MESSAGE = "To wydarzenie już się zakończyło, więc nie można się na nie zapisać.";

/**
 * Dlaczego formularz zapisu jest niedostępny; null = można się zapisać. Poza zamkniętą rejestracją:
 * wydarzenie z opłatą za nieobecność, które już się skończyło. Kasa biletów ma własne zasady.
 */
export function getFormUnavailableReason(event: Event): string | null {
  return getRegistrationUnavailableReason(event) ?? (isFeeEventOver(event) ? EVENT_OVER_MESSAGE : null);
}

/** Dane formularza zapisu dla strony rejestracji, strony wydarzenia i formularza osadzanego. */
export function toRegisterFormEvent(event: Event): RegisterFormEvent {
  const { invoiceMode } = getNoShowConfig(event);
  return {
    id: event.id,
    slug: event.slug,
    name: event.name,
    requiredFields: parseRequiredFields(event.required_attendee_fields),
    terms: getEventTerms(event),
    invoiceMode,
    gusLookupEnabled: invoiceMode !== "off" && isGusBirEnabled(),
  };
}
