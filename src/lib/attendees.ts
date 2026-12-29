import { createAdminClient } from "@/lib/supabase/admin";
import { getOwnEvent } from "@/lib/events";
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
  /** Bilet partnera: od którego partnera jest osoba; brak kolumny przed migracją = undefined. */
  partner_id?: string | null;
  /** Uczestnik sam odwołał rezerwację (status 'rejected'); brak kolumny przed migracją = undefined. */
  cancelled_at?: string | null;
  matches_generated_at: string | null;
  created_at: string;
  updated_at: string;
};

/** Kolumny listy uczestników organizatora (wiersz, wyszukiwarka, kafelki, dialog edycji, sortowanie). */
const ORGANIZER_ATTENDEE_COLUMNS =
  "id, first_name, last_name, email, company, job_title, avatar_url, status, checked_in_at, ticket_sent_at, imported_at, created_at";

/** Uczestnik na liście organizatora — bez tokenów (QR, check-in, kod kontaktu) i pól profilu. */
export type OrganizerAttendee = Pick<
  Attendee,
  | "id"
  | "first_name"
  | "last_name"
  | "email"
  | "company"
  | "job_title"
  | "avatar_url"
  | "status"
  | "checked_in_at"
  | "ticket_sent_at"
  | "imported_at"
  | "created_at"
>;

/**
 * Wszyscy uczestnicy wydarzenia, najnowsze zgłoszenia na górze — tylko kolumny listy organizatora.
 * Uprawnienie sprawdza getOwnEvent (w cache(), więc strona, która już je wywołała, nie płaci
 * drugi raz); odczyt przez service_role omija politykę RLS liczoną osobno dla każdego wiersza.
 * Brak dostępu → pusta lista, jak wcześniej przy RLS. PostgREST oddaje najwyżej 1000 wierszy
 * na zapytanie, więc komplet stronami po id, a kolejność w JS — kafelki i liczniki zakładek
 * liczą się z tej listy. Błąd bazy rzuca TransientDbError (zamiast niepełnej listy z zaniżonymi licznikami).
 */
export async function getEventAttendees(eventId: string): Promise<OrganizerAttendee[]> {
  const event = await getOwnEvent(eventId);
  if (!event) return [];
  const db = createAdminClient();
  const rows = await selectAllById<OrganizerAttendee>("event attendees", (after, size) => {
    let q = db
      .from("attendees")
      .select(ORGANIZER_ATTENDEE_COLUMNS)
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
