import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { throwIfDbError } from "@/lib/db-errors";
import { selectAllById } from "@/lib/paginate";

export type Partner = {
  id: string;
  event_id: string;
  user_id: string | null;
  name: string;
  logo_url: string | null;
  description: string | null;
  tier: string | null;
  booth_location: string | null;
  website_url: string | null;
  offer: string | null;
  social_links: unknown;
  qr_code_token: string;
  /** Limit osób z biletem partnera (migracja 20261231140000); brak = stara baza, funkcja niedostępna. */
  attendee_quota?: number | null;
  created_at: string;
  updated_at: string;
};

export async function getEventPartners(eventId: string): Promise<Partner[]> {
  const supabase = await createClient();
  const { data } = await supabase
    .from("partners")
    .select("*")
    .eq("event_id", eventId)
    .order("name", { ascending: true });

  return data ?? [];
}

export async function getPartnerById(
  eventId: string,
  partnerId: string,
): Promise<Partner | null> {
  const supabase = await createClient();
  const { data } = await supabase
    .from("partners")
    .select("*")
    .eq("id", partnerId)
    .eq("event_id", eventId)
    .maybeSingle();

  return data ?? null;
}

/**
 * Lookup partnera po tokenie QR i slug eventu — identyczny wzorzec co
 * getAttendeeByTokenAndSlug. Admin client: token jest granicą bezpieczeństwa
 * (losowe UUID), RLS nie może tego bezpiecznie wyrazić.
 */
export async function getPartnerByTokenAndEventSlug(
  token: string,
  eventSlug: string,
): Promise<Partner | null> {
  const supabase = createAdminClient();
  const { data, error } = await supabase
    .from("partners")
    .select("*, events!inner(slug)")
    .eq("qr_code_token", token)
    .eq("events.slug", eventSlug)
    .maybeSingle();
  // Błąd odczytu ≠ brak stoiska: rzucamy, zamiast pokazać „Nie znaleziono stoiska”.
  throwIfDbError("partner by token", error);

  if (!data) return null;
  const { events: _e, ...partner } = data as Partner & { events: { slug: string } };
  return partner;
}

/**
 * Liczba check-inów i leadów (lead_consent_given=true) per partner.
 * Zwraca mapę partnerId → { checkins, leads }.
 *
 * checkins ma RLS deny-all (service_role), więc czytamy adminem; zawężamy do partnerów TEGO eventu przez
 * embed (checkins nie ma własnego event_id). Komplet wierszy stronami po id (keyset, wąskie kolumny) —
 * pojedynczy select ucina się na 1000 wierszach, a wizyt na stoiskach bywa wielokrotnie więcej.
 * Błąd bazy → TransientDbError (zaniżone liczby po cichu byłyby gorsze niż „spróbuj ponownie”).
 */
export async function getPartnerStats(
  eventId: string,
): Promise<Record<string, { checkins: number; leads: number }>> {
  const admin = createAdminClient();
  const rows = await selectAllById<{ id: string; partner_id: string; lead_consent_given: boolean | null }>(
    "partner stats",
    (after, size) => {
      let q = admin
        .from("checkins")
        .select("id, partner_id, lead_consent_given, partners!inner(event_id)")
        .eq("partners.event_id", eventId);
      if (after != null) q = q.gt("id", after);
      return q.order("id", { ascending: true }).limit(size);
    },
  );

  const stats: Record<string, { checkins: number; leads: number }> = {};
  for (const row of rows) {
    if (!stats[row.partner_id]) stats[row.partner_id] = { checkins: 0, leads: 0 };
    stats[row.partner_id].checkins += 1;
    if (row.lead_consent_given) stats[row.partner_id].leads += 1;
  }
  return stats;
}

/** Partnerzy eventu przez service_role — strony uczestnika / podgląd organizatora (po autoryzacji). */
export async function getEventPartnersForParticipant(eventId: string): Promise<Partner[]> {
  const { data, error } = await createAdminClient()
    .from("partners")
    .select("*")
    .eq("event_id", eventId)
    .order("name", { ascending: true });
  throwIfDbError("partners", error);
  return (data ?? []) as Partner[];
}
