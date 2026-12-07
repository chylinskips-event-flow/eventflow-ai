"use server";

import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { getOwnOrganization } from "@/lib/organizations";
import { getCurrentAuthUser } from "@/lib/auth-user";
import { createAdminClient } from "@/lib/supabase/admin";
import { getOrigin } from "@/lib/request-origin";
import { normalizeEmail } from "@/lib/partner-portal-core";
import { isInvitableRole, ORG_ROLE_LABEL, parseEventScope, type EventScope, type InvitableRole } from "@/lib/org-roles";
import { listOrgEventOptions } from "@/lib/team";
import { hashInviteToken, inviteExpiresAt, newInviteToken, TEAM_MAX_MEMBERS } from "@/lib/team-core";
import { sendTeamInviteEmail } from "@/lib/email/team-invite";

// Zespół organizacji: zaproszenia, role i usuwanie członków — wyłącznie właściciel.

export type TeamActionState =
  | { status: "idle" }
  | { status: "success"; message: string; inviteUrl?: string }
  | { status: "error"; message: string };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const PATH = "/admin/zespol";
const NOT_OWNER = "Zespołem zarządza tylko właściciel organizacji.";

/** Zakres z formularza: „all” albo lista wydarzeń tej organizacji (inne identyfikatory odrzucamy). */
async function scopeFromForm(organizationId: string, formData: FormData): Promise<EventScope | "empty"> {
  if (formData.get("scope") !== "selected") return null;
  const allowed = (await listOrgEventOptions(organizationId)).map((e) => e.id);
  return parseEventScope(formData.getAll("event_ids"), allowed);
}

async function eventNamesFor(organizationId: string, eventIds: string[]): Promise<string[]> {
  const options = await listOrgEventOptions(organizationId);
  return options.filter((e) => eventIds.includes(e.id)).map((e) => e.name);
}

async function ownerContext() {
  const [organization, user] = await Promise.all([getOwnOrganization("owner"), getCurrentAuthUser()]);
  if (!organization || !user) return null;
  return { organization, user };
}

/** Wysłanie (albo ponowne wysłanie) zaproszenia. Nowy token unieważnia poprzedni link. */
async function issueInvitation(
  ctx: NonNullable<Awaited<ReturnType<typeof ownerContext>>>,
  email: string,
  role: InvitableRole,
  eventIds: string[] | null,
): Promise<TeamActionState> {
  const admin = createAdminClient();
  const token = newInviteToken();
  const row = {
    organization_id: ctx.organization.id,
    email,
    role,
    token_hash: hashInviteToken(token),
    invited_by: ctx.user.id,
    expires_at: inviteExpiresAt(),
    event_ids: eventIds,
  };
  // Jedno aktywne zaproszenie na adres: poprzednie oznaczamy jako unieważnione.
  await admin
    .from("organization_invitations")
    .update({ revoked_at: new Date().toISOString() })
    .eq("organization_id", ctx.organization.id)
    .eq("email", email)
    .is("accepted_at", null)
    .is("revoked_at", null);
  const { error } = await admin.from("organization_invitations").insert(row);
  if (error) {
    console.error("[team] invite failed", JSON.stringify({ code: error.code, message: error.message }));
    return { status: "error", message: "Nie udało się utworzyć zaproszenia. Spróbuj ponownie." };
  }

  const inviteUrl = `${getOrigin(await headers())}/zaproszenie/${token}`;
  revalidatePath(PATH);
  try {
    await sendTeamInviteEmail({
      to: email,
      organizationName: ctx.organization.name,
      inviterEmail: ctx.user.email,
      role,
      inviteUrl,
      eventNames: eventIds ? await eventNamesFor(ctx.organization.id, eventIds) : null,
    });
  } catch (e) {
    console.error("[team] invite email failed", e instanceof Error ? e.message : e);
    return {
      status: "success",
      message: "Zaproszenie utworzone, ale e-mail nie został wysłany. Przekaż link ręcznie:",
      inviteUrl,
    };
  }
  return { status: "success", message: `Zaproszenie wysłane na ${email}.`, inviteUrl };
}

export async function inviteTeamMember(_prev: TeamActionState, formData: FormData): Promise<TeamActionState> {
  const ctx = await ownerContext();
  if (!ctx) return { status: "error", message: NOT_OWNER };

  const email = normalizeEmail(formData.get("email"));
  const role = formData.get("role");
  if (!email) return { status: "error", message: "Podaj poprawny adres e-mail." };
  if (!isInvitableRole(role)) return { status: "error", message: "Wybierz rolę." };
  if (ctx.user.email && email === ctx.user.email.toLowerCase()) {
    return { status: "error", message: "To Twój adres: jako właściciel masz już pełny dostęp." };
  }

  const admin = createAdminClient();
  const { data: members, count } = await admin
    .from("organization_members")
    .select("user_id", { count: "exact" })
    .eq("organization_id", ctx.organization.id);
  if ((count ?? 0) >= TEAM_MAX_MEMBERS) {
    return { status: "error", message: `Zespół może liczyć najwyżej ${TEAM_MAX_MEMBERS} osób. Usuń kogoś, żeby zaprosić nową osobę.` };
  }
  // Osoba już w zespole: nie wysyłamy zaproszenia, rolę zmienia się na liście.
  for (const m of (members ?? []) as { user_id: string }[]) {
    const { data } = await admin.auth.admin.getUserById(m.user_id);
    if (data.user?.email?.toLowerCase() === email) {
      return { status: "error", message: "Ta osoba jest już w zespole. Rolę zmienisz na liście poniżej." };
    }
  }

  const scope = await scopeFromForm(ctx.organization.id, formData);
  if (scope === "empty") return { status: "error", message: "Zaznacz co najmniej jedno wydarzenie albo wybierz „Wszystkie wydarzenia”." };
  return issueInvitation(ctx, email, role, scope);
}

export async function resendTeamInvitation(invitationId: string): Promise<TeamActionState> {
  const ctx = await ownerContext();
  if (!ctx) return { status: "error", message: NOT_OWNER };
  if (!UUID.test(invitationId)) return { status: "error", message: "Zaproszenie nie istnieje." };
  const { data } = await createAdminClient()
    .from("organization_invitations")
    .select("email, role, event_ids")
    .eq("id", invitationId)
    .eq("organization_id", ctx.organization.id)
    .is("accepted_at", null)
    .is("revoked_at", null)
    .maybeSingle();
  if (!data || !isInvitableRole(data.role)) return { status: "error", message: "Zaproszenie nie istnieje." };
  return issueInvitation(ctx, data.email as string, data.role, (data.event_ids as string[] | null) ?? null);
}

export async function revokeTeamInvitation(invitationId: string): Promise<TeamActionState> {
  const ctx = await ownerContext();
  if (!ctx) return { status: "error", message: NOT_OWNER };
  if (!UUID.test(invitationId)) return { status: "error", message: "Zaproszenie nie istnieje." };
  const { error } = await createAdminClient()
    .from("organization_invitations")
    .update({ revoked_at: new Date().toISOString() })
    .eq("id", invitationId)
    .eq("organization_id", ctx.organization.id)
    .is("accepted_at", null);
  if (error) return { status: "error", message: "Nie udało się anulować zaproszenia." };
  revalidatePath(PATH);
  return { status: "success", message: "Zaproszenie anulowane. Link przestał działać." };
}

export async function changeTeamMemberRole(userId: string, role: string): Promise<TeamActionState> {
  const ctx = await ownerContext();
  if (!ctx) return { status: "error", message: NOT_OWNER };
  if (!UUID.test(userId) || !isInvitableRole(role)) return { status: "error", message: "Nieprawidłowa zmiana roli." };
  const { data, error } = await createAdminClient()
    .from("organization_members")
    .update({ role })
    .eq("organization_id", ctx.organization.id)
    .eq("user_id", userId)
    .select("user_id");
  if (error || !data?.length) return { status: "error", message: "Nie udało się zmienić roli." };
  revalidatePath(PATH);
  return { status: "success", message: `Nowa rola: ${ORG_ROLE_LABEL[role]}.` };
}

/** Usunięcie z zespołu odcina dostęp przy następnym żądaniu (rola sprawdzana na każdej stronie). */
export async function removeTeamMember(userId: string): Promise<TeamActionState> {
  const ctx = await ownerContext();
  if (!ctx) return { status: "error", message: NOT_OWNER };
  if (!UUID.test(userId)) return { status: "error", message: "Nieprawidłowa osoba." };
  const { data, error } = await createAdminClient()
    .from("organization_members")
    .delete()
    .eq("organization_id", ctx.organization.id)
    .eq("user_id", userId)
    .select("user_id");
  if (error || !data?.length) return { status: "error", message: "Nie udało się usunąć osoby z zespołu." };
  revalidatePath(PATH);
  return { status: "success", message: "Osoba usunięta z zespołu." };
}

/** Zmiana zakresu: wszystkie wydarzenia albo wybrane. Działa od następnego żądania tej osoby. */
export async function changeTeamMemberAccess(
  userId: string,
  _prev: TeamActionState,
  formData: FormData,
): Promise<TeamActionState> {
  const ctx = await ownerContext();
  if (!ctx) return { status: "error", message: NOT_OWNER };
  if (!UUID.test(userId)) return { status: "error", message: "Nieprawidłowa osoba." };
  const scope = await scopeFromForm(ctx.organization.id, formData);
  if (scope === "empty") return { status: "error", message: "Zaznacz co najmniej jedno wydarzenie albo wybierz „Wszystkie wydarzenia”." };
  const { data, error } = await createAdminClient()
    .from("organization_members")
    .update({ event_ids: scope })
    .eq("organization_id", ctx.organization.id)
    .eq("user_id", userId)
    .select("user_id");
  if (error || !data?.length) return { status: "error", message: "Nie udało się zmienić dostępu." };
  revalidatePath(PATH);
  return {
    status: "success",
    message: scope ? `Dostęp do wybranych wydarzeń: ${scope.length}.` : "Dostęp do wszystkich wydarzeń.",
  };
}
