import { createClient } from "@/lib/supabase/server";
import { selectAllById } from "@/lib/paginate";

export type AttendeeStatus = "pending" | "approved" | "rejected";

export type Attendee = {
  id: string;
  event_id: string;
  first_name: string | null;
  last_name: string | null;
  email: string | null;
  company: string | null;
  job_title: string | null;
  industry: string | null;
  interests: string[] | null;
  goal: string | null;
  looking_for: string | null;
  avatar_url: string | null;
  gdpr_consent_at: string | null;
  marketing_consent: boolean;
  networking_visible: boolean;
  points: number;
  level: string;
  status: AttendeeStatus;
  qr_code_token: string;
  contact_code: string;
  checked_in_at: string | null;
  checked_in_by: string | null;
  check_in_token: string;
  imported_at: string | null;
  ticket_sent_at: string | null;
  matches_generated_at: string | null;
  created_at: string;
  updated_at: string;
};

/**
 * Wszyscy uczestnicy wydarzenia, najnowsze zgłoszenia na górze. Klient z sesją (RLS decyduje,
 * czy organizator widzi to wydarzenie). PostgREST oddaje najwyżej 1000 wierszy na zapytanie,
 * więc komplet stronami po id, a kolejność w JS — kafelki i liczniki zakładek liczą się z tej listy.
 * Błąd bazy rzuca TransientDbError (zamiast niepełnej listy z zaniżonymi licznikami).
 */
export async function getEventAttendees(eventId: string): Promise<Attendee[]> {
  const supabase = await createClient();
  const rows = await selectAllById<Attendee>("event attendees", (after, size) => {
    let q = supabase
      .from("attendees")
      .select("*")
      .eq("event_id", eventId)
      .order("id", { ascending: true })
      .limit(size);
    if (after !== null) q = q.gt("id", after);
    return q;
  });
  return rows.sort(
    (a, b) =>
      Date.parse(b.created_at) - Date.parse(a.created_at) || (a.id < b.id ? 1 : a.id > b.id ? -1 : 0),
  );
}
