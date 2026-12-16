import { throwIfDbError } from "@/lib/db-errors";
import { createAdminClient } from "@/lib/supabase/admin";

/**
 * Zwraca zbiór session_id dodanych przez danego uczestnika do jego agendy.
 * Używa service_role — uczestnik nie ma sesji Supabase Auth, więc RLS nie ma
 * jak zweryfikować "kto pyta"; tożsamość jest już ustalona server-side przez
 * getCurrentAttendee() przed wywołaniem tej funkcji.
 *
 * Błąd bazy rzuca TransientDbError (strona → ekran „Spróbuj ponownie”), zamiast udawać
 * pustą agendę — pusta „Moja agenda” pod obciążeniem wyglądała jak utrata danych.
 */
export async function getAttendeeAgendaSessionIds(
  attendeeId: string,
): Promise<Set<string>> {
  const supabase = createAdminClient();
  const { data, error } = await supabase
    .from("agenda_items")
    .select("session_id")
    .eq("attendee_id", attendeeId);
  throwIfDbError("agenda_items", error);

  return new Set((data ?? []).map((row) => row.session_id as string));
}
