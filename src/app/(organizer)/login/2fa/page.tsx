import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { safeNextPath } from "@/lib/auth-callback";
import { aalFromAccessToken, needsSecondFactor } from "@/lib/mfa-core";
import { SecondFactorForm } from "./second-factor-form";

export const metadata: Metadata = { title: "Kod weryfikacyjny" };

// Drugi krok logowania organizatora z włączonym 2FA (middleware kieruje tu sesje aal1).
export default async function SecondFactorPage({ searchParams }: { searchParams: Promise<{ next?: string }> }) {
  const [{ next: rawNext }, supabase] = await Promise.all([searchParams, createClient()]);
  const next = safeNextPath(rawNext);
  const [{ data: userData }, { data: session }] = await Promise.all([
    supabase.auth.getUser(),
    supabase.auth.getSession(),
  ]);
  const user = userData.user;
  if (!user) redirect("/login");
  if (!needsSecondFactor(user.factors, aalFromAccessToken(session.session?.access_token))) redirect(next);

  return <SecondFactorForm next={next} email={user.email ?? null} />;
}
