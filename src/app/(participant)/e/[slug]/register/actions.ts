"use server";

import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { createAdminClient } from "@/lib/supabase/admin";
import { getOrigin } from "@/lib/request-origin";
import { buildEventInternalPath } from "@/lib/event-url";
import {
  sendAttendeeConfirmationEmail,
  sendAttendeePendingApprovalEmail,
} from "@/lib/email/attendee-confirmation";
import {
  setAttendeeSessionCookie,
} from "@/lib/attendee-session";
import { getRegistrationUnavailableReason, type Event } from "@/lib/events";
import { ATTENDEE_LIMIT_MESSAGE, isAttendeeLimitReached } from "@/lib/entitlements";
import {
  DUPLICATE_REGISTRATION_ERROR_MESSAGE,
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
  checkRegistrationRateLimit,
  REGISTRATION_RATE_LIMITED_MESSAGE,
} from "@/lib/registration-rate-limit";

export type RegisterAttendeeState = {
  status: "idle" | "error" | "already_registered";
  message?: string;
  /** Chwilowy problem z bazą — ponowienie za chwilę ma sens (dane formularza są poprawne). */
  retryable?: boolean;
};

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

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
    return { status: "error", message: "Podaj imię." };
  }

  if (
    (typeof firstName === "string" && firstName.trim().length > NAME_MAX) ||
    (typeof lastName === "string" && lastName.trim().length > NAME_MAX) ||
    (typeof email === "string" && email.trim().length > EMAIL_MAX)
  ) {
    return { status: "error", message: "Imię, nazwisko albo e-mail są za długie." };
  }

  if (typeof lastName !== "string" || !lastName.trim()) {
    return { status: "error", message: "Podaj nazwisko." };
  }

  if (typeof email !== "string" || !EMAIL_PATTERN.test(email.trim())) {
    return { status: "error", message: "Podaj poprawny adres email." };
  }

  if (!gdprConsent) {
    return {
      status: "error",
      message: "Zgoda na przetwarzanie danych jest wymagana, żeby się zarejestrować.",
    };
  }

  const supabase = createAdminClient();
  const trimmedEmail = email.trim();
  const trimmedFirstName = firstName.trim();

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
  const unavailable = getRegistrationUnavailableReason(event);
  if (unavailable) return { status: "error", message: unavailable };
  const missing = missingFieldMessage(
    missingRequiredFields(parseRequiredFields(event.required_attendee_fields), {
      ...profile,
    }),
  );
  if (missing) return { status: "error", message: missing };
  if (await eventUsesTickets(event.id)) return { status: "error", message: TICKETS_ONLY_MESSAGE };

  // Limit prób (e-mail i IP) przed sprawdzeniem duplikatu, zapisem i mailem: po przekroczeniu
  // odpowiedź jest taka sama dla adresu nowego i już zarejestrowanego.
  if (!(await checkRegistrationRateLimit({ eventId: event.id, email: trimmedEmail, headers: await headers() }))) {
    return { status: "error", message: REGISTRATION_RATE_LIMITED_MESSAGE, retryable: true };
  }

  // Ten sam adres już zarejestrowany w tym wydarzeniu → bez nowego rekordu, link do panelu.
  const duplicateMessage = await handleDuplicateRegistration({
    eventId: event.id,
    slug: event.slug,
    email: trimmedEmail,
    headers: await headers(),
  });
  if (duplicateMessage) {
    return { status: "already_registered", message: duplicateMessage };
  }

  if (await isAttendeeLimitReached(event)) {
    return { status: "error", message: ATTENDEE_LIMIT_MESSAGE };
  }

  const { data: attendee, error } = await supabase
    .from("attendees")
    .insert({
      event_id: eventId,
      first_name: trimmedFirstName,
      last_name: lastName.trim(),
      email: trimmedEmail,
      ...profile,
      gdpr_consent_at: new Date().toISOString(),
      marketing_consent: marketingConsent === "on",
      status: event.requires_approval ? "pending" : "approved",
    })
    .select("qr_code_token, check_in_token")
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

  try {
    if (event.requires_approval) {
      await sendAttendeePendingApprovalEmail({
        to: trimmedEmail,
        firstName: trimmedFirstName,
        event,
      });
    } else {
      await sendAttendeeConfirmationEmail({
        to: trimmedEmail,
        firstName: trimmedFirstName,
        event,
        qrCodeToken: attendee.qr_code_token,
        checkInToken: attendee.check_in_token,
        origin,
      });
    }
  } catch (emailError) {
    console.error("Failed to send attendee registration email:", emailError);
  }

  const cookieStore = await cookies();
  setAttendeeSessionCookie(cookieStore, event.id, attendee.qr_code_token);

  // Uwaga: cookie ustawiamy też dla statusu 'pending' — getCurrentAttendee()
  // (Krok 2.3) i tak nie uzna takiego attendee za zalogowanego, dopóki
  // status nie zmieni się na 'approved'. Dzięki temu, gdy organizator
  // zatwierdzi zgłoszenie, ta sama przeglądarka automatycznie odzyska dostęp
  // bez konieczności ponownego klikania linku z emaila.
  const status = event.requires_approval ? "pending" : "approved";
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
