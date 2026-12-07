"use server";

import { redirect } from "next/navigation";
import { getCurrentAuthUser } from "@/lib/auth-user";
import { getCurrentMembership } from "@/lib/organizations";
import { createAdminClient } from "@/lib/supabase/admin";

/** Członek zespołu sam opuszcza organizację (właściciel nie — organizacja musi mieć właściciela). */
export async function leaveTeam(): Promise<{ status: "error"; message: string } | void> {
  const [membership, user] = await Promise.all([getCurrentMembership(), getCurrentAuthUser()]);
  if (!membership || !user || membership.role === "owner") {
    return { status: "error", message: "Właściciel nie może opuścić własnej organizacji." };
  }
  const { error } = await createAdminClient()
    .from("organization_members")
    .delete()
    .eq("organization_id", membership.organization.id)
    .eq("user_id", user.id);
  if (error) return { status: "error", message: "Nie udało się opuścić zespołu. Spróbuj ponownie." };
  redirect("/onboarding");
}
