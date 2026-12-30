"use server";

import { revalidatePath } from "next/cache";
import { getOwnEvent } from "@/lib/events";
import { eventHasEnded } from "@/lib/no-show-core";
import { setFeeInvoiced, setFeeWaived, type FeeMarkResult } from "@/lib/registration-terms";

export type FeeMarkState = { ok: true } | { ok: false; message: string };

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const MESSAGES: Record<Extract<FeeMarkResult, { ok: false }>["reason"], string> = {
  not_found: "Nie znaleziono tej osoby na liście.",
  conflict: "Ta osoba ma już inne oznaczenie. Odśwież stronę i najpierw je cofnij.",
  unavailable: "Ta funkcja wymaga aktualizacji bazy danych. Skontaktuj się z administratorem.",
  error: "Nie udało się zapisać. Spróbuj ponownie.",
};

// Uprawnienia jak przy oznaczaniu faktur za zamówienia (getOwnEvent: właściciel albo organizator
// z dostępem do wydarzenia; recepcja nie). Zapis zawęża event_id. Oznaczać można po wydarzeniu.
async function mark(
  eventId: string,
  attendeeId: string,
  on: boolean,
  write: typeof setFeeWaived,
): Promise<FeeMarkState> {
  if (!UUID_PATTERN.test(attendeeId)) return { ok: false, message: MESSAGES.not_found };
  const event = await getOwnEvent(eventId);
  if (!event) return { ok: false, message: "Brak dostępu." };
  if (on && !eventHasEnded(event)) {
    return { ok: false, message: "Lista osób do obciążenia powstaje po zakończeniu wydarzenia." };
  }
  const result = await write(event.id, attendeeId, on);
  if (!result.ok) return { ok: false, message: MESSAGES[result.reason] };
  revalidatePath(`/admin/events/${event.id}/attendees/nieobecni`);
  return { ok: true };
}

/** „Zwolnij z opłaty” (false = cofnij). */
export async function markFeeWaived(eventId: string, attendeeId: string, waived: boolean): Promise<FeeMarkState> {
  return mark(eventId, attendeeId, waived === true, setFeeWaived);
}

/** „Faktura wystawiona” w programie księgowym organizatora (false = cofnij). */
export async function markFeeInvoiced(eventId: string, attendeeId: string, invoiced: boolean): Promise<FeeMarkState> {
  return mark(eventId, attendeeId, invoiced === true, setFeeInvoiced);
}
