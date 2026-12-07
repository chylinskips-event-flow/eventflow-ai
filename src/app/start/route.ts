import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { findPublicPlan } from "@/lib/plans-public";
import { startRedirectPath } from "@/lib/start-flow";

// „Wybierz pakiet” z cennika. Nic nie zapisuje — tylko kieruje do kolejnego kroku:
// logowanie (nowa osoba), onboarding (konto bez organizacji) albo strona Pakiety w panelu.
export async function GET(request: NextRequest) {
  const plan = await findPublicPlan(request.nextUrl.searchParams.get("plan"));
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  let hasOrganization = false;
  if (user) {
    // Własna organizacja albo członkostwo w zespole.
    const { data } = await supabase.rpc("current_user_org_role");
    hasOrganization = Boolean((data as unknown[] | null)?.length);
  }

  const path = startRedirectPath({ planKey: plan?.key ?? null, loggedIn: Boolean(user), hasOrganization });
  return NextResponse.redirect(new URL(path, request.url));
}
