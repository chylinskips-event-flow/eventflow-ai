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
import { handleDuplicateRegistration } from "@/lib/duplicate-registration";
import { eventUsesTickets, TICKETS_ONLY_MESSAGE } from "@/lib/tickets";
import { missingFieldMessage, missingRequiredFields, parseRequiredFields } from "@/lib/attendee-fields";

export type RegisterAttendeeState = {
  status: "idle" | "error" | "already_registered";
  message?: string;
};

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export async function registerAttendee(
  eventId: string,
  slug: string,
  _prevState: RegisterAttendeeState,
  formData: FormData,
): Promise<RegisterAttendeeState> {
  const firstName = formData.get("first_name");
  const lastName = formData.get("last_name");
  const email = formData.get("email");
  const company = formData.get("company");
  const jobTitle = formData.get("job_title");
  const industry = formData.get("industry");
  const goal = formData.get("goal");
  const interests = formData.getAll("interests").filter(
    (value): value is string => typeof value === "string" && value.length > 0,
  );
  const gdprConsent = formData.get("gdpr_consent");
  const marketingConsent = formData.get("marketing_consent");

  if (typeof firstName !== "string" || !firstName.trim()) {
    return { status: "error", message: "Podaj imię." };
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

  const { data: event } = await supabase
    .from("events")
    .select("*")
    .eq("id", eventId)
    .is("deleted_at", null)
    .maybeSingle<Event>();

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
      company,
      job_title: jobTitle,
      industry,
      interests,
      goal,
    }),
  );
  if (missing) return { status: "error", message: missing };
  if (await eventUsesTickets(event.id)) return { status: "error", message: TICKETS_ONLY_MESSAGE };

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
      company: typeof company === "string" && company.trim() ? company.trim() : null,
      job_title: typeof jobTitle === "string" && jobTitle.trim() ? jobTitle.trim() : null,
      industry: typeof industry === "string" && industry.trim() ? industry.trim() : null,
      interests: interests.length > 0 ? interests : null,
      goal: typeof goal === "string" && goal.trim() ? goal.trim() : null,
      gdpr_consent_at: new Date().toISOString(),
      marketing_consent: marketingConsent === "on",
      status: event.requires_approval ? "pending" : "approved",
    })
    .select("qr_code_token, check_in_token")
    .single();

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
  redirect(
    buildEventInternalPath(
      slug,
      `/welcome?name=${encodeURIComponent(firstName.trim())}&status=${status}`,
      origin,
    ),
  );
}
