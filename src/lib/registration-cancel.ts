import { queueAttendeeEmail } from "@/lib/email/outbox";
import { cancelAttendeeRegistration, type CancelResult } from "@/lib/registration-terms";

// Osobny plik: maile uczestnika czytają registration-terms, a kolejka maili importuje te maile —
// razem byłby to import w kółko.

/**
 * Uczestnik odwołuje swoją rezerwację: zapis w bazie i mail z potwierdzeniem (tylko przy pierwszym
 * odwołaniu). Tożsamość sprawdza wywołujący (sesja albo token z linku); limit prób i usunięcie
 * cookie sesji też należą do niego. Nigdy nie rzuca z powodu maila.
 */
export async function cancelRegistrationAndNotify(p: {
  eventId: string;
  attendee: { id: string; email: string | null; first_name: string | null };
  origin: string;
}): Promise<{ result: CancelResult; late: boolean }> {
  const outcome = await cancelAttendeeRegistration(p.attendee.id, p.eventId);
  if (outcome.result === "cancelled" && p.attendee.email) {
    await queueAttendeeEmail({
      kind: "attendee_cancelled",
      eventId: p.eventId,
      attendeeId: p.attendee.id,
      to: p.attendee.email,
      firstName: p.attendee.first_name ?? "",
      origin: p.origin,
    });
  }
  return outcome;
}
