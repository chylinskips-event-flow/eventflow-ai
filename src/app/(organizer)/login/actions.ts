"use server";

import { headers } from "next/headers";
import { createClient } from "@/lib/supabase/server";
import { getOrigin } from "@/lib/request-origin";
import { findPublicPlan } from "@/lib/plans-public";
import { startNextPath } from "@/lib/start-flow";

export type MagicLinkState = {
  status: "idle" | "sent" | "error";
  message?: string;
};

export async function signInWithMagicLink(
  _prevState: MagicLinkState,
  formData: FormData,
): Promise<MagicLinkState> {
  const email = formData.get("email");

  if (typeof email !== "string" || !email) {
    return { status: "error", message: "Podaj adres email." };
  }

  const headersList = await headers();
  const origin = getOrigin(headersList);

  // Pakiet wybrany na cenniku przechodzi przez link logowania (/start dokończy ścieżkę).
  const plan = await findPublicPlan(formData.get("plan"));
  const next = startNextPath(plan?.key ?? null);

  const supabase = await createClient();
  const { error } = await supabase.auth.signInWithOtp({
    email,
    options: {
      emailRedirectTo: `${origin}/auth/callback?next=${encodeURIComponent(next)}`,
    },
  });

  if (error) {
    return {
      status: "error",
      message:
        (typeof error.message === "string" && error.message) ||
        "Nie udało się wysłać linku logowania. Spróbuj ponownie.",
    };
  }

  return { status: "sent" };
}
