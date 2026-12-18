// Bilety partnera — odczyty i zapisy przez service_role. Autoryzację (getPartnerContext po stronie
// partnera, getOwnEvent po stronie organizatora) robi wywołujący PRZED wejściem tutaj; każda funkcja
// i tak zawęża zapytania do partner_id i event_id z kontekstu.
//
// Osoba partnera = wiersz attendees ze status 'approved', partner_id i check_in_token (recepcja melduje
// ją jak każdego uczestnika). Bez zamówień i biletów sprzedaży — pula biletów w sprzedaży bez zmian.
// Liczy się do limitu uczestników planu (max_attendees_per_event).
//
// Bez migracji 20261231140000 (brak kolumn / funkcji): odczyty zwracają available = false, a zakładka
// partnera i sekcja organizatora informują, że funkcja jest jeszcze niedostępna.
import { createAdminClient } from "@/lib/supabase/admin";
import { getLimit } from "@/lib/entitlements";
import { queueAttendeeEmail } from "@/lib/email/outbox";
import { consumeDailyUsage, consumeDailyUsageKey } from "@/lib/usage-limits";
import {
  PARTNER_TICKET_PER_RECIPIENT_DAILY,
  isMissingPartnerAttendeesSchema,
  partnerTicketDailyLimit,
  readAddResult,
  type AddPartnerAttendeeResult,
  type PartnerAttendeeInput,
  type PartnerAttendeeView,
} from "@/lib/partner-attendees-core";

const VIEW_COLUMNS = "id, first_name, last_name, email, checked_in_at, ticket_sent_at, created_at";
// Limit 1000 osób na partnera (CHECK w bazie) = jedna strona PostgREST.
const LIST_MAX = 1000;

export type PartnerAttendeesData =
  | { available: false }
  | { available: true; quota: number; attendees: PartnerAttendeeView[] };

/** Limit partnera z wiersza partners (select *); undefined = kolumny nie ma (stara baza). */
export function partnerQuota(partner: { attendee_quota?: number | null }): number | null {
  return typeof partner.attendee_quota === "number" ? partner.attendee_quota : null;
}

/** Aktywne osoby partnera (pending/approved) w wydarzeniu — od najnowszych. */
export async function getPartnerAttendees(
  partner: { id: string; attendee_quota?: number | null },
  eventId: string,
): Promise<PartnerAttendeesData> {
  const quota = partnerQuota(partner);
  if (quota === null) return { available: false };
  const { data, error } = await createAdminClient()
    .from("attendees")
    .select(VIEW_COLUMNS)
    .eq("partner_id", partner.id)
    .eq("event_id", eventId)
    .in("status", ["pending", "approved"])
    .order("created_at", { ascending: false })
    .limit(LIST_MAX);
  if (error) {
    if (isMissingPartnerAttendeesSchema(error)) return { available: false };
    console.error("[partner-attendees] list read failed:", error.code ?? "unknown");
    return { available: true, quota, attendees: [] };
  }
  return { available: true, quota, attendees: (data ?? []) as PartnerAttendeeView[] };
}

export type AddOutcome =
  | { result: AddPartnerAttendeeResult; attendeeId: string | null; mailQueued: boolean }
  | { result: "unavailable_feature" | "error"; attendeeId: null; mailQueued: false };

/**
 * Dodaje osobę partnera (add_partner_attendee: limit partnera pod blokadą wiersza, duplikat adresu,
 * limit planu) i kolejkuje mail z biletem (ponowienia w kolejce). Limity maili (adres, partner,
 * organizacja — queuePartnerTicket) zużywane dopiero po udanym dodaniu — wyczerpany: osoba zostaje,
 * bilet do ponownej wysyłki później (mailQueued = false).
 */
export async function addPartnerAttendee(params: {
  partner: { id: string; name: string; quota: number };
  event: { id: string; organization_id: string };
  person: PartnerAttendeeInput;
  origin: string;
}): Promise<AddOutcome> {
  const { partner, event, person, origin } = params;
  const planLimit = await getLimit(event.organization_id, "max_attendees_per_event");
  const { data, error } = await createAdminClient().rpc("add_partner_attendee", {
    p_partner_id: partner.id,
    p_event_id: event.id,
    p_first_name: person.firstName,
    p_last_name: person.lastName,
    p_email: person.email,
    p_plan_limit: planLimit,
  });
  if (error) {
    if (isMissingPartnerAttendeesSchema(error)) return { result: "unavailable_feature", attendeeId: null, mailQueued: false };
    // Wyzwalacz limitu planu w bazie (gdy obejmuje też tę rolę) — ten sam komunikat co limit z aplikacji.
    if (error.code === "P0001") return { result: "plan_limit", attendeeId: null, mailQueued: false };
    console.error("[partner-attendees] add failed:", error.code ?? "unknown");
    return { result: "error", attendeeId: null, mailQueued: false };
  }
  const parsed = readAddResult(data);
  if (!parsed) {
    console.error("[partner-attendees] add: unexpected result shape");
    return { result: "error", attendeeId: null, mailQueued: false };
  }
  if (parsed.result !== "added" || !parsed.attendeeId) return { ...parsed, mailQueued: false };

  const mailQueued = await queuePartnerTicket({
    partnerId: partner.id,
    partnerName: partner.name,
    partnerQuota: partner.quota,
    eventId: event.id,
    organizationId: event.organization_id,
    attendeeId: parsed.attendeeId,
    to: person.email,
    firstName: person.firstName,
    origin,
  });
  return { result: "added", attendeeId: parsed.attendeeId, mailQueued };
}

/**
 * Ile maili z biletem partnera poszło na ten adres w wydarzeniu w ciągu ostatniej doby (email_outbox,
 * wiersze z markTicketSent — tylko bilety partnera). Usunięcie osoby przez partnera nie kasuje wiersza
 * (status 'rejected'), więc historia zostaje. Brak tabeli / błąd odczytu → 0 (nie blokujemy wysyłki;
 * limity partnera i organizacji działają dalej).
 */
async function recentPartnerTicketsTo(eventId: string, to: string): Promise<number> {
  const since = new Date(Date.now() - 24 * 3600_000).toISOString();
  const { count, error } = await createAdminClient()
    .from("email_outbox")
    .select("id", { count: "exact", head: true })
    .eq("event_id", eventId)
    .eq("kind", "attendee_confirmation")
    .eq("payload->>to", to.trim().toLowerCase())
    .eq("payload->>markTicketSent", "true")
    .gte("created_at", since);
  if (error) {
    if (!isMissingPartnerAttendeesSchema(error)) console.error("[partner-attendees] recipient count failed:", error.code ?? "unknown");
    return 0;
  }
  return count ?? 0;
}

/**
 * Mail z biletem partnera przez kolejkę (ponowienia); false = wyczerpany któryś limit dzienny:
 * na adres (PARTNER_TICKET_PER_RECIPIENT_DAILY w wydarzeniu), na partnera (partnerTicketDailyLimit)
 * albo wspólny organizacji (partner_ticket_emails). Kolejność: najpierw odczyt bez zużycia, potem
 * licznik partnera, na końcu organizacji — partner nie zużyje limitu organizacji ponad swój.
 */
export async function queuePartnerTicket(p: {
  partnerId: string;
  partnerName: string;
  partnerQuota: number;
  eventId: string;
  organizationId: string;
  attendeeId: string;
  to: string;
  firstName: string;
  origin: string;
}): Promise<boolean> {
  if ((await recentPartnerTicketsTo(p.eventId, p.to)) >= PARTNER_TICKET_PER_RECIPIENT_DAILY) return false;
  if (
    !(await consumeDailyUsageKey(
      p.organizationId,
      `partner_ticket_emails:${p.partnerId}`,
      partnerTicketDailyLimit(p.partnerQuota),
    ))
  ) {
    return false;
  }
  if (!(await consumeDailyUsage(p.organizationId, "partner_ticket_emails"))) return false;
  await queueAttendeeEmail({
    kind: "attendee_confirmation",
    eventId: p.eventId,
    attendeeId: p.attendeeId,
    to: p.to,
    firstName: p.firstName,
    templateType: "registration_approved",
    origin: p.origin,
    partnerName: p.partnerName,
    markTicketSent: true,
  });
  return true;
}

/** Jedna osoba partnera (do ponownej wysyłki i usuwania) — null, gdy nie należy do partnera/wydarzenia. */
export async function getPartnerAttendee(
  partnerId: string,
  eventId: string,
  attendeeId: string,
): Promise<(PartnerAttendeeView & { status: string }) | null> {
  const { data, error } = await createAdminClient()
    .from("attendees")
    .select(`${VIEW_COLUMNS}, status`)
    .eq("id", attendeeId)
    .eq("partner_id", partnerId)
    .eq("event_id", eventId)
    .maybeSingle();
  if (error) {
    if (!isMissingPartnerAttendeesSchema(error)) console.error("[partner-attendees] read failed:", error.code ?? "unknown");
    return null;
  }
  return (data as (PartnerAttendeeView & { status: string }) | null) ?? null;
}

export type RemoveOutcome = "removed" | "checked_in" | "not_found" | "error";

/**
 * Usunięcie osoby partnera z listy — tylko niezameldowanej. NIE kasujemy wiersza: osoba mogła już
 * aktywować konto (link z maila) i zostawić dane, które nie należą do partnera (zgody i odpowiedzi
 * u innych partnerów, wiadomości, kontakty — kaskady FK). Jeden warunkowy UPDATE na 'rejected'
 * (partner, wydarzenie, aktywny status, checked_in_at IS NULL), więc zameldowanie na recepcji w tej
 * samej chwili nie zginie. Bilet przestaje działać (sesja i recepcja wymagają 'approved'), mail
 * z kolejki jest anulowany (status_changed), miejsce w limicie partnera i planu wraca. Pełne
 * usunięcie danych zostaje organizatorowi (deleteAttendeeCompletely). Historia w email_outbox
 * zostaje — limit maili na adres działa także po „usuń i dodaj ponownie”.
 */
export async function removePartnerAttendee(
  partnerId: string,
  eventId: string,
  attendeeId: string,
): Promise<RemoveOutcome> {
  const { data, error } = await createAdminClient()
    .from("attendees")
    .update({ status: "rejected" })
    .eq("id", attendeeId)
    .eq("partner_id", partnerId)
    .eq("event_id", eventId)
    .in("status", ["pending", "approved"])
    .is("checked_in_at", null)
    .select("id");
  if (error) {
    console.error("[partner-attendees] remove failed:", error.code ?? "unknown");
    return "error";
  }
  if (!data?.length) {
    const still = await getPartnerAttendee(partnerId, eventId, attendeeId);
    return still?.checked_in_at && still.status !== "rejected" ? "checked_in" : "not_found";
  }
  return "removed";
}

type PartnerAttendeeRow = { id: string; partner_id: string; status: string };

async function readPartnerAttendeeRows(eventId: string): Promise<PartnerAttendeeRow[]> {
  const db = createAdminClient();
  const out: PartnerAttendeeRow[] = [];
  let after: string | null = null;
  // Stronami po id: wiele partnerów × do 1000 osób może przekroczyć limit 1000 wierszy PostgREST.
  for (let page = 0; page < 200; page++) {
    let q = db
      .from("attendees")
      .select("id, partner_id, status")
      .eq("event_id", eventId)
      .not("partner_id", "is", null)
      .order("id", { ascending: true })
      .limit(1000);
    if (after !== null) q = q.gt("id", after);
    const { data, error } = await q;
    if (error) {
      if (!isMissingPartnerAttendeesSchema(error)) console.error("[partner-attendees] labels read failed:", error.code ?? "unknown");
      return out;
    }
    const rows = (data ?? []) as PartnerAttendeeRow[];
    out.push(...rows);
    if (rows.length < 1000) break;
    after = rows[rows.length - 1].id;
  }
  return out;
}

/**
 * Organizator: przy których uczestnikach pokazać „Od partnera: <nazwa>” (lista uczestników).
 * Stara baza albo błąd odczytu → pusta mapa (lista działa jak dotąd, bez oznaczeń).
 */
export async function getPartnerAttendeeLabels(eventId: string): Promise<Record<string, string>> {
  const rows = await readPartnerAttendeeRows(eventId);
  if (rows.length === 0) return {};
  const { data, error } = await createAdminClient().from("partners").select("id, name").eq("event_id", eventId);
  if (error) {
    console.error("[partner-attendees] partner names read failed:", error.code ?? "unknown");
    return {};
  }
  const names = new Map(((data ?? []) as { id: string; name: string }[]).map((p) => [p.id, p.name]));
  const labels: Record<string, string> = {};
  for (const r of rows) labels[r.id] = names.get(r.partner_id) ?? "Partner";
  return labels;
}
