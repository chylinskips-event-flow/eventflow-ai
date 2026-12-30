"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { getOwnEvent } from "@/lib/events";
import { deleteAttendeeCompletely } from "@/lib/attendee-deletion";
import { queueAttendeeEmail } from "@/lib/email/outbox";
import { getOrigin } from "@/lib/request-origin";
import { headers } from "next/headers";
import { isActiveEmailConflict } from "@/lib/duplicate-registration";
import { normalizeEmail } from "@/lib/access-link-core";
import { feeBinds, hasNoShowColumns } from "@/lib/no-show-core";
import { readRegistrationTerms } from "@/lib/registration-terms";

export type AttendeeModerationState = {
  status: "idle" | "error" | "success";
  message?: string;
  /** Zapis się udał, ale organizator powinien o czymś wiedzieć. */
  notice?: string;
};

// Lista w panelu mogła się otworzyć, zanim uczestnik sam odwołał rezerwację. Decyzja organizatora
// nie zmienia wtedy zgłoszenia: zatwierdzenie przywróciłoby zobowiązanie do opłaty bez zgody tej osoby,
// a odrzucenie wysłałoby zbędny mail. Kto chce wrócić, zapisuje się ponownie.
const CANCELLED_MESSAGE = "Tego zgłoszenia nie ma już na liście albo uczestnik sam odwołał rezerwację. Odśwież stronę.";

const APPROVED_LATE_NOTICE =
  "Uczestnik zatwierdzony. Termin bezpłatnego odwołania już minął, więc tej osoby nie obejmie opłata za nieobecność.";

/** Zatwierdzenie po terminie zwalnia z opłaty. Błąd odczytu nie cofa zatwierdzenia, tylko pomija informację. */
async function approvedWithoutFee(event: { id: string; starts_at: string | null; ends_at: string | null }, attendeeId: string) {
  try {
    const terms = await readRegistrationTerms(attendeeId, event.id);
    return Boolean(terms && terms.feeNet !== null && !feeBinds(terms, event));
  } catch {
    return false;
  }
}

export async function approveAttendee(
  eventId: string,
  attendeeId: string,
): Promise<AttendeeModerationState> {
  const event = await getOwnEvent(eventId);
  if (!event) {
    return { status: "error", message: "Event nie został znaleziony." };
  }

  const supabase = await createClient();
  const update = supabase
    .from("attendees")
    .update({ status: "approved" })
    .eq("id", attendeeId)
    .eq("event_id", eventId);
  const guarded = hasNoShowColumns(event);
  const { data: attendee, error } = await (guarded ? update.is("cancelled_at", null) : update)
    .select("email, first_name, qr_code_token, check_in_token")
    .single();
  if (guarded && error?.code === "PGRST116") return { status: "error", message: CANCELLED_MESSAGE };

  // Zatwierdzenie (np. wcześniej odrzuconego) zgłoszenia, gdy ten sam adres ma już inne aktywne
  // zgłoszenie w wydarzeniu — blokuje to unikalny indeks. Nie logujemy error.details (zawiera e-mail).
  if (isActiveEmailConflict(error)) {
    return {
      status: "error",
      message: "Ten adres e-mail ma już aktywne zgłoszenie na to wydarzenie.",
    };
  }

  if (error || !attendee) {
    return {
      status: "error",
      message: "Nie udało się zatwierdzić uczestnika. Spróbuj ponownie.",
    };
  }

  // Mail z biletem przez kolejkę (wysyłka po odpowiedzi, z ponowieniami); nigdy nie rzuca.
  if (attendee.email) {
    await queueAttendeeEmail({
      kind: "attendee_confirmation",
      eventId,
      attendeeId,
      to: attendee.email,
      firstName: attendee.first_name ?? "",
      templateType: "registration_approved",
      origin: getOrigin(await headers()),
    });
  }

  revalidatePath(`/admin/events/${eventId}/attendees`);
  return {
    status: "success",
    message: "Uczestnik zatwierdzony.",
    ...(guarded && (await approvedWithoutFee(event, attendeeId)) ? { notice: APPROVED_LATE_NOTICE } : {}),
  };
}

export async function rejectAttendee(
  eventId: string,
  attendeeId: string,
): Promise<AttendeeModerationState> {
  const event = await getOwnEvent(eventId);
  if (!event) {
    return { status: "error", message: "Event nie został znaleziony." };
  }

  const supabase = await createClient();
  const update = supabase
    .from("attendees")
    .update({ status: "rejected" })
    .eq("id", attendeeId)
    .eq("event_id", eventId);
  const guarded = hasNoShowColumns(event);
  const { data: attendee, error } = await (guarded ? update.is("cancelled_at", null) : update)
    .select("email, first_name")
    .single();
  if (guarded && error?.code === "PGRST116") return { status: "error", message: CANCELLED_MESSAGE };

  if (error || !attendee) {
    return {
      status: "error",
      message: "Nie udało się odrzucić uczestnika. Spróbuj ponownie.",
    };
  }

  // Bilet wydany bez płatności (darmowy / rabat 100%) przy wydarzeniu z zatwierdzaniem: odrzucone
  // zgłoszenie oddaje miejsce w puli i użycie kodu rabatowego. Organizator jest już zweryfikowany
  // (getOwnEvent + aktualizacja przez RLS), funkcja działa tylko w obrębie tego wydarzenia.
  // Zamówienia opłacone nie są ruszane — o zwrocie decyduje organizator.
  const { error: releaseError } = await createAdminClient().rpc("release_rejected_attendee_tickets", {
    p_event_id: eventId,
    p_attendee_id: attendeeId,
  });
  if (releaseError) {
    console.error("Failed to release tickets of rejected attendee:", releaseError);
  }

  if (attendee.email) {
    await queueAttendeeEmail({
      kind: "attendee_rejected",
      eventId,
      attendeeId,
      to: attendee.email,
      firstName: attendee.first_name ?? "",
      origin: getOrigin(await headers()),
    });
  }

  revalidatePath(`/admin/events/${eventId}/attendees`);
  return { status: "success", message: "Uczestnik odrzucony." };
}

export async function updateAttendeeAsOrganizer(
  eventId: string,
  attendeeId: string,
  formData: FormData,
): Promise<AttendeeModerationState> {
  const event = await getOwnEvent(eventId);
  if (!event) {
    return { status: "error", message: "Event nie został znaleziony." };
  }

  const firstName = formData.get("first_name");
  const lastName = formData.get("last_name");
  const email = formData.get("email");
  const company = formData.get("company");
  const jobTitle = formData.get("job_title");

  if (typeof email !== "string" || !email.trim()) {
    return { status: "error", message: "Adres e-mail jest wymagany." };
  }
  // Zapisujemy adres w postaci znormalizowanej (trim + małe litery), tak jak przy rejestracji.
  const normalizedEmail = normalizeEmail(email);
  if (!normalizedEmail) {
    return { status: "error", message: "Podaj poprawny adres e-mail." };
  }

  const admin = createAdminClient();
  const { error } = await admin
    .from("attendees")
    .update({
      first_name: typeof firstName === "string" ? firstName.trim() || null : null,
      last_name: typeof lastName === "string" ? lastName.trim() || null : null,
      email: normalizedEmail,
      company: typeof company === "string" ? company.trim() || null : null,
      job_title: typeof jobTitle === "string" ? jobTitle.trim() || null : null,
    })
    .eq("id", attendeeId)
    .eq("event_id", eventId);

  if (isActiveEmailConflict(error)) {
    return {
      status: "error",
      message: "Ten adres e-mail jest już przypisany do innego aktywnego uczestnika tego wydarzenia.",
    };
  }
  if (error) {
    return { status: "error", message: "Nie udało się zaktualizować danych. Spróbuj ponownie." };
  }

  revalidatePath(`/admin/events/${eventId}/attendees`);
  return { status: "success", message: "Dane uczestnika zaktualizowane." };
}

/**
 * Trwałe usunięcie danych uczestnika przez organizatora (RODO na żądanie osoby
 * zgłoszone organizatorowi).
 *
 * Własność weryfikowana przez getOwnEvent (RLS na events zwróci event tylko
 * właścicielowi). Dodatkowo potwierdzamy, że uczestnik należy do TEGO eventu,
 * zanim skasujemy — attendeeId z klienta nie może wskazać kogoś spoza eventu.
 */
export async function deleteAttendeeAsOrganizer(
  eventId: string,
  attendeeId: string,
): Promise<AttendeeModerationState> {
  const event = await getOwnEvent(eventId);
  if (!event) {
    return { status: "error", message: "Event nie został znaleziony." };
  }

  // Kontrola przynależności do eventu — service_role, bo po chwili i tak
  // kasujemy adminem; RLS-owy klient i tak nie widzi cudzych uczestników.
  const admin = createAdminClient();
  const { data: attendee } = await admin
    .from("attendees")
    .select("id")
    .eq("id", attendeeId)
    .eq("event_id", eventId)
    .maybeSingle();

  if (!attendee) {
    return { status: "error", message: "Uczestnik nie należy do tego wydarzenia." };
  }

  const { error } = await deleteAttendeeCompletely(attendeeId);
  if (error) {
    return {
      status: "error",
      message: "Nie udało się usunąć uczestnika. Spróbuj ponownie.",
    };
  }

  revalidatePath(`/admin/events/${eventId}/attendees`);
  return { status: "success", message: "Dane uczestnika usunięte." };
}
