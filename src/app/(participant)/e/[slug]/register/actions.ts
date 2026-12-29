"use server";

import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { createAdminClient } from "@/lib/supabase/admin";
import { getOrigin } from "@/lib/request-origin";
import { buildEventInternalPath } from "@/lib/event-url";
import { queueAttendeeEmail } from "@/lib/email/outbox";
import {
  setAttendeeSessionCookie,
} from "@/lib/attendee-session";
import { type Event } from "@/lib/events";
import { ATTENDEE_LIMIT_MESSAGE, isAttendeeLimitReached } from "@/lib/entitlements";
import {
  DUPLICATE_REGISTRATION_ERROR_MESSAGE,
  getActiveRegistration,
  handleDuplicateRegistration,
  isActiveEmailConflict,
} from "@/lib/duplicate-registration";
import { eventUsesTickets, TICKETS_ONLY_MESSAGE } from "@/lib/tickets";
import { isTransientDbError, throwIfDbError, TRANSIENT_MESSAGE } from "@/lib/db-errors";
import {
  EMAIL_MAX,
  NAME_MAX,
  missingFieldMessage,
  missingRequiredFields,
  parseRequiredFields,
  profileFromForm,
} from "@/lib/attendee-fields";
import {
  getNoShowConfig,
  parseRegistrationTermsForm,
  type NoShowTerms,
  type RegistrationInvoiceMode,
} from "@/lib/no-show-core";
import { cancelCookieName } from "@/lib/cancel-link";
import { getFormUnavailableReason } from "@/lib/register-form-event";
import { registerAttendeeWithTerms } from "@/lib/registration-terms";
import {
  checkRegistrationRateLimit,
  REGISTRATION_RATE_LIMITED_MESSAGE,
} from "@/lib/registration-rate-limit";

export type RegisterAttendeeState = {
  status: "idle" | "error" | "already_registered";
  message?: string;
  /** Chwilowy problem z bazą — ponowienie za chwilę ma sens (dane formularza są poprawne). */
  retryable?: boolean;
  /** Krok formularza, w którym trzeba coś poprawić (brak = zostań w bieżącym). */
  step?: 1 | 2;
  /** Aktualne ustawienia wydarzenia, gdy błąd dotyczy warunków udziału albo danych do faktury. */
  current?: { terms: NoShowTerms | null; invoiceMode: RegistrationInvoiceMode };
  /** Warunki zmieniły się od otwarcia formularza — trzeba je przeczytać i zaakceptować ponownie. */
  termsChanged?: boolean;
};

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/**
 * Uruchamia odczyt od razu (równolegle z innymi), a wynik odbiera się później. Gdy akcja zakończy
 * się wcześniej (np. limit prób), odrzucenie nie jest nieobsłużone; przy odbiorze błąd leci dalej
 * w tym samym miejscu co przy kolejnym await.
 */
function startEarly<T>(promise: Promise<T>): Promise<T> {
  promise.catch(() => {});
  return promise;
}

export async function registerAttendee(
  eventId: string,
  slug: string,
  prevState: RegisterAttendeeState,
  formData: FormData,
): Promise<RegisterAttendeeState> {
  try {
    return await registerAttendeeUnsafe(eventId, slug, prevState, formData);
  } catch (error) {
    // Chwilowa awaria bazy (odczyt wydarzenia, biletów…) to nie „wydarzenie nie istnieje” —
    // zwracamy komunikat zamiast wyjątku. redirect() i inne błędy lecą dalej bez zmian.
    if (isTransientDbError(error)) {
      console.error("[registration] db read failed:", error.code || "unknown");
      return { status: "error", message: TRANSIENT_MESSAGE, retryable: true };
    }
    throw error;
  }
}

async function registerAttendeeUnsafe(
  eventId: string,
  slug: string,
  _prevState: RegisterAttendeeState,
  formData: FormData,
): Promise<RegisterAttendeeState> {
  const firstName = formData.get("first_name");
  const lastName = formData.get("last_name");
  const email = formData.get("email");
  // Pola profilu: przycięte, z limitami długości i celem tylko z listy (wspólne z kasą biletów).
  const profile = profileFromForm(formData);
  const gdprConsent = formData.get("gdpr_consent");
  const marketingConsent = formData.get("marketing_consent");

  if (typeof firstName !== "string" || !firstName.trim()) {
    return { status: "error", message: "Podaj imię.", step: 1 };
  }

  if (
    (typeof firstName === "string" && firstName.trim().length > NAME_MAX) ||
    (typeof lastName === "string" && lastName.trim().length > NAME_MAX) ||
    (typeof email === "string" && email.trim().length > EMAIL_MAX)
  ) {
    return { status: "error", message: "Imię, nazwisko albo e-mail są za długie.", step: 1 };
  }

  if (typeof lastName !== "string" || !lastName.trim()) {
    return { status: "error", message: "Podaj nazwisko.", step: 1 };
  }

  if (typeof email !== "string" || !EMAIL_PATTERN.test(email.trim())) {
    return { status: "error", message: "Podaj poprawny adres email.", step: 1 };
  }

  if (!gdprConsent) {
    return {
      status: "error",
      message: "Zgoda na przetwarzanie danych jest wymagana, żeby się zarejestrować.",
      step: 1,
    };
  }

  const supabase = createAdminClient();
  const trimmedEmail = email.trim();
  const trimmedFirstName = firstName.trim();

  // Sprawdzenie biletów zależy tylko od eventId — rusza równolegle z odczytem wydarzenia.
  // Wynik odbieramy w tym samym miejscu co dawniej (po walidacji wydarzenia).
  const usesTicketsPromise = startEarly(eventUsesTickets(eventId));

  const { data: event, error: eventError } = await supabase
    .from("events")
    .select("*")
    .eq("id", eventId)
    .is("deleted_at", null)
    .maybeSingle<Event>();
  throwIfDbError("register event", eventError);

  if (!event) {
    return {
      status: "error",
      message: "Nie udało się zarejestrować. Spróbuj ponownie.",
    };
  }

  // Strona rejestracji sprawdza to samo, ale akcję da się wywołać z pominięciem strony.
  const unavailable = getFormUnavailableReason(event);
  if (unavailable) return { status: "error", message: unavailable };
  const missing = missingFieldMessage(
    missingRequiredFields(parseRequiredFields(event.required_attendee_fields), {
      ...profile,
    }),
  );
  if (missing) return { status: "error", message: missing, step: 1 };
  if (await usesTicketsPromise) return { status: "error", message: TICKETS_ONLY_MESSAGE };

  // Opłata za nieobecność i dane do faktury — według ustawień wydarzenia odczytanych przed chwilą.
  const terms = parseRegistrationTermsForm(event, formData, trimmedEmail);
  if (!terms.ok) {
    return {
      status: "error",
      message: terms.message,
      step: terms.code === "invoice_invalid" ? 2 : 1,
      current: { terms: terms.terms, invoiceMode: getNoShowConfig(event).invoiceMode },
      ...(terms.code === "terms_changed" ? { termsChanged: true } : {}),
    };
  }

  const requestHeaders = await headers();
  // Odczyty duplikatu i limitu uczestników (same SELECT-y) ruszają równolegle z limitem prób.
  // Ich wyniki odbieramy dopiero po przejściu limitu, a skutki (mail z linkiem, zapis) dzieją się
  // później — kolejność decyzji i odpowiedzi bez zmian.
  const activePromise = startEarly(getActiveRegistration(event.id, trimmedEmail));
  const limitReachedPromise = startEarly(isAttendeeLimitReached(event));

  // Limit prób (e-mail i IP) przed sprawdzeniem duplikatu, zapisem i mailem: po przekroczeniu
  // odpowiedź jest taka sama dla adresu nowego i już zarejestrowanego.
  if (!(await checkRegistrationRateLimit({ eventId: event.id, email: trimmedEmail, headers: requestHeaders }))) {
    return { status: "error", message: REGISTRATION_RATE_LIMITED_MESSAGE, retryable: true };
  }

  // Ten sam adres już zarejestrowany w tym wydarzeniu → bez nowego rekordu, link do panelu.
  const duplicateMessage = await handleDuplicateRegistration({
    eventId: event.id,
    slug: event.slug,
    email: trimmedEmail,
    headers: requestHeaders,
    active: await activePromise,
  });
  if (duplicateMessage) {
    return { status: "already_registered", message: duplicateMessage };
  }

  if (await limitReachedPromise) {
    return { status: "error", message: ATTENDEE_LIMIT_MESSAGE };
  }

  const status = event.requires_approval ? "pending" : "approved";
  // Z warunkami: uczestnik i zaakceptowana treść (oraz dane do faktury) zapisują się razem albo wcale.
  const { data: attendee, error } = terms.record
    ? await registerAttendeeWithTerms({
        eventId: event.id,
        firstName: trimmedFirstName,
        lastName: lastName.trim(),
        email: trimmedEmail,
        profile,
        marketingConsent: marketingConsent === "on",
        status,
        terms: terms.record,
      })
    : await supabase
        .from("attendees")
        .insert({
          event_id: eventId,
          first_name: trimmedFirstName,
          last_name: lastName.trim(),
          email: trimmedEmail,
          ...profile,
          gdpr_consent_at: new Date().toISOString(),
          marketing_consent: marketingConsent === "on",
          status,
        })
        .select("id, qr_code_token, check_in_token")
        .single();

  // Równoległa rejestracja tego samego adresu wygrała wyścig (unikalny indeks w bazie):
  // traktujemy to jak duplikat wykryty wyżej — bez cookie i bez maila potwierdzającego.
  if (isActiveEmailConflict(error)) {
    const conflictMessage = await handleDuplicateRegistration({
      eventId: event.id,
      slug: event.slug,
      email: trimmedEmail,
      headers: await headers(),
    });
    return { status: "already_registered", message: conflictMessage ?? DUPLICATE_REGISTRATION_ERROR_MESSAGE };
  }

  if (error || !attendee) {
    return {
      status: "error",
      message: "Nie udało się zarejestrować. Spróbuj ponownie.",
    };
  }

  const headersList = await headers();
  const origin = getOrigin(headersList);

  // Mail idzie przez kolejkę po odpowiedzi — rejestracja nie czeka na Resend.
  // queueAttendeeEmail nigdy nie rzuca (błąd zapisu → wysyłka po odpowiedzi bez kolejki).
  await queueAttendeeEmail({
    kind: event.requires_approval ? "attendee_pending" : "attendee_confirmation",
    eventId: event.id,
    attendeeId: attendee.id,
    to: trimmedEmail,
    firstName: trimmedFirstName,
    templateType: "registration_confirmed",
    origin,
  });

  const cookieStore = await cookies();
  setAttendeeSessionCookie(cookieStore, event.id, attendee.qr_code_token);
  // Strona odwołania ma dotyczyć osoby zapisanej teraz, a nie rezerwacji z wcześniej otwartego linku.
  if (cookieStore.has(cancelCookieName(event.id))) cookieStore.delete(cancelCookieName(event.id));

  // Uwaga: cookie ustawiamy też dla statusu 'pending' — getCurrentAttendee()
  // (Krok 2.3) i tak nie uzna takiego attendee za zalogowanego, dopóki
  // status nie zmieni się na 'approved'. Dzięki temu, gdy organizator
  // zatwierdzi zgłoszenie, ta sama przeglądarka automatycznie odzyska dostęp
  // bez konieczności ponownego klikania linku z emaila.
  // Formularz osadzony na stronie organizatora: podziękowanie zostaje w ramce.
  if (formData.get("embed") === "1") {
    redirect(`/embed/${encodeURIComponent(slug)}/gotowe?name=${encodeURIComponent(firstName.trim())}&status=${status}`);
  }
  redirect(
    buildEventInternalPath(
      slug,
      `/welcome?name=${encodeURIComponent(firstName.trim())}&status=${status}`,
      origin,
    ),
  );
}
