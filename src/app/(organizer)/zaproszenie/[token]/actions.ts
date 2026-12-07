"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { getOrigin } from "@/lib/request-origin";
import { getTeamInvitationByToken } from "@/lib/team";
import { emailMatches, invitationStatus } from "@/lib/team-core";

export type TeamInviteState = { status: "idle" | "sent" | "error"; message?: string };

const STALE = "Zaproszenie jest nieaktualne. Poproś o nowe.";

/** Link logowania na adres z zaproszenia (adres z bazy, nie z formularza). Po zalogowaniu wraca tutaj. */
export async function sendTeamInviteLoginLink(token: string): Promise<TeamInviteState> {
  const invite = await getTeamInvitationByToken(token);
  if (!invite || invitationStatus(invite) !== "pending") return { status: "error", message: STALE };
  const origin = getOrigin(await headers());
  const supabase = await createClient();
  const { error } = await supabase.auth.signInWithOtp({
    email: invite.email,
    options: { emailRedirectTo: `${origin}/auth/callback?next=${encodeURIComponent(`/zaproszenie/${token}`)}` },
  });
  if (error) {
    console.error("[team] invite otp failed", JSON.stringify({ status: error.status, message: error.message }));
    return { status: "error", message: "Nie udało się wysłać linku. Spróbuj ponownie za chwilę." };
  }
  return { status: "sent" };
}

/** Przyjęcie zaproszenia: zalogowane konto z adresem z zaproszenia dołącza do zespołu. */
export async function acceptTeamInvitation(token: string): Promise<TeamInviteState> {
  const supabase = await createClient();
  const [invite, { data: auth }] = await Promise.all([getTeamInvitationByToken(token), supabase.auth.getUser()]);
  const user = auth.user;
  if (!user) return { status: "error", message: "Zaloguj się, żeby przyjąć zaproszenie." };
  if (!invite || invitationStatus(invite) !== "pending") return { status: "error", message: STALE };
  if (!emailMatches(invite.email, user.email)) {
    return { status: "error", message: "Zaproszenie jest dla innego adresu e-mail. Zaloguj się właściwym kontem." };
  }

  const admin = createAdminClient();
  const { error } = await admin.from("organization_members").insert({
    organization_id: invite.organizationId,
    user_id: user.id,
    role: invite.role,
    event_ids: invite.eventIds,
  });
  if (error) {
    // Baza pilnuje jednej organizacji na konto (własna albo członkostwo).
    if (error.code === "23505") {
      return {
        status: "error",
        message:
          "To konto należy już do organizacji w Eventro. Jedno konto może być w jednej organizacji: przyjmij zaproszenie z innego adresu albo poproś o zaproszenie na inny e-mail.",
      };
    }
    console.error("[team] accept failed", JSON.stringify({ code: error.code, message: error.message }));
    return { status: "error", message: "Nie udało się dołączyć do zespołu. Spróbuj ponownie." };
  }
  await admin
    .from("organization_invitations")
    .update({ accepted_at: new Date().toISOString(), accepted_by: user.id })
    .eq("id", invite.id);
  redirect("/admin");
}
