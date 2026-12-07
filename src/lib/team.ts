// Zespół organizacji — odczyt i zapis (service role). WYŁĄCZNIE po sprawdzeniu roli
// wywołującego (getOwnOrganization("owner")) albo zaproszenia z tokenem i adresu e-mail konta.
import { createAdminClient } from "@/lib/supabase/admin";
import { isInvitableRole, type InvitableRole } from "@/lib/org-roles";
import { hashInviteToken, isInviteTokenShape } from "@/lib/team-core";

export type TeamMember = { userId: string; email: string | null; role: InvitableRole; createdAt: string; eventIds: string[] | null };
export type TeamInvitation = {
  id: string;
  email: string;
  role: InvitableRole;
  createdAt: string;
  expiresAt: string;
  expired: boolean;
  eventIds: string[] | null;
};

export async function listTeam(organizationId: string): Promise<{ members: TeamMember[]; invitations: TeamInvitation[] }> {
  const admin = createAdminClient();
  const now = Date.now();
  const [{ data: memberRows }, { data: inviteRows }] = await Promise.all([
    admin
      .from("organization_members")
      .select("user_id, role, created_at, event_ids")
      .eq("organization_id", organizationId)
      .order("created_at", { ascending: true }),
    admin
      .from("organization_invitations")
      .select("id, email, role, created_at, expires_at, event_ids")
      .eq("organization_id", organizationId)
      .is("accepted_at", null)
      .is("revoked_at", null)
      .order("created_at", { ascending: false }),
  ]);
  const rows = (memberRows ?? []) as { user_id: string; role: string; created_at: string; event_ids: string[] | null }[];
  const emails = await Promise.all(
    rows.map(async (m) => (await admin.auth.admin.getUserById(m.user_id)).data.user?.email ?? null),
  );
  return {
    members: rows
      .filter((m) => isInvitableRole(m.role))
      .map((m, i) => ({
        userId: m.user_id,
        email: emails[i],
        role: m.role as InvitableRole,
        createdAt: m.created_at,
        eventIds: m.event_ids ?? null,
      })),
    invitations: ((inviteRows ?? []) as { id: string; email: string; role: string; created_at: string; expires_at: string; event_ids: string[] | null }[])
      .filter((r) => isInvitableRole(r.role))
      .map((r) => ({
        id: r.id,
        email: r.email,
        role: r.role as InvitableRole,
        createdAt: r.created_at,
        expiresAt: r.expires_at,
        expired: new Date(r.expires_at).getTime() <= now,
        eventIds: r.event_ids ?? null,
      })),
  };
}

export type InvitationByToken = {
  id: string;
  organizationId: string;
  organizationName: string;
  email: string;
  role: InvitableRole;
  expires_at: string;
  accepted_at: string | null;
  revoked_at: string | null;
  eventIds: string[] | null;
};

/** Zaproszenie po tokenie z linku (porównanie skrótu). Nieprawidłowy token → null. */
export async function getTeamInvitationByToken(token: string): Promise<InvitationByToken | null> {
  if (!isInviteTokenShape(token)) return null;
  const { data } = await createAdminClient()
    .from("organization_invitations")
    .select("id, organization_id, email, role, expires_at, accepted_at, revoked_at, event_ids, organizations(name)")
    .eq("token_hash", hashInviteToken(token))
    .maybeSingle();
  if (!data || !isInvitableRole(data.role)) return null;
  const org = data.organizations as unknown as { name: string } | null;
  return {
    id: data.id as string,
    organizationId: data.organization_id as string,
    organizationName: org?.name ?? "Organizacja",
    email: data.email as string,
    role: data.role,
    expires_at: data.expires_at as string,
    accepted_at: (data.accepted_at as string | null) ?? null,
    revoked_at: (data.revoked_at as string | null) ?? null,
    eventIds: (data.event_ids as string[] | null) ?? null,
  };
}

export type OrgEventOption = { id: string; name: string };

/** Wydarzenia organizacji do wyboru zakresu dostępu (bez usuniętych), najnowsze najpierw. */
export async function listOrgEventOptions(organizationId: string): Promise<OrgEventOption[]> {
  const { data } = await createAdminClient()
    .from("events")
    .select("id, name")
    .eq("organization_id", organizationId)
    .is("deleted_at", null)
    .order("starts_at", { ascending: false, nullsFirst: false })
    .limit(200);
  return ((data ?? []) as OrgEventOption[]).map((e) => ({ id: e.id, name: e.name }));
}
