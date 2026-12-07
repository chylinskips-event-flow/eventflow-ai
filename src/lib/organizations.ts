import { cache } from "react";
import { createClient } from "@/lib/supabase/server";
import { isOrgRole, roleAtLeast, type EventScope, type OrgRole } from "@/lib/org-roles";
import { getCurrentAuthUser } from "@/lib/auth-user";
import { redirectIfSuspended } from "@/lib/suspension";

export type Organization = {
  id: string;
  name: string;
  slug: string;
  owner_user_id: string;
  plan: string;
  billing_email: string | null;
  created_at: string;
  updated_at: string;
};

export type OrgMembership = { organization: Organization; role: OrgRole; eventIds: EventScope };

/**
 * Organizacja zalogowanego użytkownika i jego rola (właściciel albo członek zespołu) —
 * raz na żądanie. Konto należy najwyżej do jednej organizacji (pilnuje baza).
 */
export const getCurrentMembership = cache(async (): Promise<OrgMembership | null> => {
  const [supabase, user] = await Promise.all([createClient(), getCurrentAuthUser()]);
  if (!user) return null;

  // Zawieszone konto (panel operatora) — brak dostępu do danych organizatora.
  const [, { data: rows }] = await Promise.all([redirectIfSuspended(), supabase.rpc("current_user_org_role")]);
  const row = (rows as { organization_id: string; role: string; event_ids: string[] | null }[] | null)?.[0];
  if (!row || !isOrgRole(row.role)) return null;

  const { data: organization } = await supabase
    .from("organizations")
    .select("*")
    .eq("id", row.organization_id)
    .maybeSingle();
  if (!organization) return null;
  return { organization, role: row.role, eventIds: Array.isArray(row.event_ids) ? row.event_ids : null };
});

/**
 * Organizacja zalogowanego użytkownika, o ile ma w niej co najmniej rolę `minRole`
 * (domyślnie organizator: recepcja nie widzi reszty panelu; plan, API i zespół — tylko właściciel).
 */
export async function getOwnOrganization(
  minRole: OrgRole = "organizer",
  { allEvents = true }: { allEvents?: boolean } = {},
): Promise<(Organization & { role: OrgRole; eventIds: EventScope }) | null> {
  const membership = await getCurrentMembership();
  if (!membership || !roleAtLeast(membership.role, minRole)) return null;
  // Domyślnie zmiany całej organizacji (nowe wydarzenie itd.) — osoba z dostępem tylko do
  // wybranych wydarzeń dostaje organizację wyłącznie tam, gdzie wywołujący poda allEvents: false.
  if (allEvents && membership.role !== "owner" && membership.eventIds !== null) return null;
  return { ...membership.organization, role: membership.role, eventIds: membership.eventIds };
}
