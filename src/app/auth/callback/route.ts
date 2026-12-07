import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { failedLoginRedirectPath, safeNextPath } from "@/lib/auth-callback";
import { aalFromAccessToken, needsSecondFactor, secondFactorPath } from "@/lib/mfa-core";

export async function GET(request: NextRequest) {
  const { searchParams, origin } = request.nextUrl;
  const code = searchParams.get("code");
  const rawNext = searchParams.get("next");
  const next = safeNextPath(rawNext);

  if (code) {
    const supabase = await createClient();
    const { error } = await supabase.auth.exchangeCodeForSession(code);

    if (!error) {
      // Konto z 2FA: najpierw kod z aplikacji, potem cel.
      const [{ data: userData }, { data: session }] = await Promise.all([
        supabase.auth.getUser(),
        supabase.auth.getSession(),
      ]);
      if (needsSecondFactor(userData.user?.factors, aalFromAccessToken(session.session?.access_token))) {
        return NextResponse.redirect(`${origin}${secondFactorPath(next)}`);
      }
      return NextResponse.redirect(`${origin}${next}`);
    }
  }

  const providerError = searchParams.has("error") || searchParams.has("error_description");
  return NextResponse.redirect(`${origin}${failedLoginRedirectPath(rawNext, providerError)}`);
}
