"use server";

import { headers } from "next/headers";
import { createClient } from "@/lib/supabase/server";
import { getOrigin } from "@/lib/request-origin";
import { findPublicPlan } from "@/lib/plans-public";
import { startNextPath } from "@/lib/start-flow";
import { redirect } from "next/navigation";
import { OAUTH_PROVIDERS, enabledOAuthProviders, isOAuthProvider } from "@/lib/oauth-providers";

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

export type OAuthState = { status: "idle" | "error"; message?: string };

/**
 * Logowanie przez Google / Microsoft: Supabase zwraca adres dostawcy (PKCE — weryfikator w
 * ciasteczku), a po zgodzie dostawca wraca przez /auth/callback jak link z maila (z pakietem).
 * To samo konto, gdy adres e-mail jest już zarejestrowany (Supabase łączy tożsamości).
 */
export async function signInWithOAuthProvider(_prev: OAuthState, formData: FormData): Promise<OAuthState> {
  const provider = formData.get("provider");
  if (!isOAuthProvider(provider) || !enabledOAuthProviders().includes(provider)) {
    return { status: "error", message: "Ten sposób logowania nie jest dostępny." };
  }
  const origin = getOrigin(await headers());
  const plan = await findPublicPlan(formData.get("plan"));
  const next = startNextPath(plan?.key ?? null);

  const supabase = await createClient();
  const { data, error } = await supabase.auth.signInWithOAuth({
    provider,
    options: {
      redirectTo: `${origin}/auth/callback?next=${encodeURIComponent(next)}`,
      ...(OAUTH_PROVIDERS[provider].scopes ? { scopes: OAUTH_PROVIDERS[provider].scopes } : {}),
    },
  });
  if (error || !data?.url) {
    return { status: "error", message: `Nie udało się rozpocząć logowania przez ${OAUTH_PROVIDERS[provider].label}. Spróbuj ponownie.` };
  }
  redirect(data.url);
}
