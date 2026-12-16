import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { throwIfDbError } from "@/lib/db-errors";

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
 * Liczba check-inów per partner. checkins ma RLS deny-all (service_role), więc
 * czytamy adminem; zawężamy do partnerów TEGO eventu przez embed (checkins nie
 * ma własnego event_id). Zwraca mapę partnerId → liczba.
 */
export async function getPartnerCheckinCounts(
  eventId: string,
): Promise<Record<string, number>> {
  const admin = createAdminClient();
  const { data } = await admin
    .from("checkins")
    .select("partner_id, partners!inner(event_id)")
    .eq("partners.event_id", eventId);

  const counts: Record<string, number> = {};
  for (const row of (data ?? []) as { partner_id: string }[]) {
    counts[row.partner_id] = (counts[row.partner_id] ?? 0) + 1;
  }
  return counts;
}

/**
 * Liczba check-inów i leadów (lead_consent_given=true) per partner.
 * Zwraca mapę partnerId → { checkins, leads }.
 */
export async function getPartnerStats(
  eventId: string,
): Promise<Record<string, { checkins: number; leads: number }>> {
  const admin = createAdminClient();
  const { data } = await admin
    .from("checkins")
    .select("partner_id, lead_consent_given, partners!inner(event_id)")
    .eq("partners.event_id", eventId);

  const stats: Record<string, { checkins: number; leads: number }> = {};
  for (const row of (data ?? []) as { partner_id: string; lead_consent_given: boolean }[]) {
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
