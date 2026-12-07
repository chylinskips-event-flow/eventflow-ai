import type { Metadata } from "next";
import Link from "next/link";
import { CheckCircle2, Clock, Mail, MailX, UserX, UsersRound, type LucideIcon } from "lucide-react";
import { createClient } from "@/lib/supabase/server";
import { getTeamInvitationByToken } from "@/lib/team";
import { emailMatches, invitationStatus } from "@/lib/team-core";
import { maskEmail } from "@/lib/partner-portal-core";
import { ORG_ROLE_DESCRIPTION, ORG_ROLE_LABEL } from "@/lib/org-roles";
import { StatusScreen } from "@/components/status-screen";
import { Button } from "@/components/ui/button";
import { signOut } from "../../actions";
import { AcceptInviteButton, InviteLoginButton } from "./invite-buttons";

export const metadata: Metadata = { title: "Zaproszenie do zespołu", robots: { index: false, follow: false } };

export default async function TeamInvitePage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const supabase = await createClient();
  const [invite, { data: auth }] = await Promise.all([getTeamInvitationByToken(token), supabase.auth.getUser()]);
  const user = auth.user;

  const screen = (
    title: string,
    body: React.ReactNode,
    look: { icon: LucideIcon; tone?: "neutral" | "primary" | "warning" | "danger" } = { icon: MailX },
    eyebrow?: string,
  ) => (
    <StatusScreen icon={look.icon} tone={look.tone} title={title} eyebrow={eyebrow}>
      {body}
    </StatusScreen>
  );

  if (!invite || invitationStatus(invite) === "revoked") {
    return screen(
      "Zaproszenie nieaktualne",
      <p>Link jest nieprawidłowy albo zaproszenie zostało anulowane. Poproś osobę, która Cię zaprosiła, o nowe.</p>,
    );
  }

  const eyebrow = invite.organizationName;
  const status = invitationStatus(invite);
  if (status === "accepted") {
    return screen(
      "Zaproszenie zostało już przyjęte",
      <Button asChild size="lg" className="mt-2">
        <Link href="/admin">Przejdź do panelu</Link>
      </Button>,
      { icon: CheckCircle2, tone: "primary" },
      eyebrow,
    );
  }
  if (status === "expired") {
    return screen(
      "Zaproszenie wygasło",
      <p>Poproś osobę, która Cię zaprosiła, o ponowne wysłanie zaproszenia.</p>,
      { icon: Clock, tone: "warning" },
      eyebrow,
    );
  }

  const roleInfo = (
    <p className="text-foreground">
      Zaproszenie do zespołu <strong>{invite.organizationName}</strong> w Eventro, rola:{" "}
      <strong>{ORG_ROLE_LABEL[invite.role]}</strong>. {ORG_ROLE_DESCRIPTION[invite.role]}
    </p>
  );

  if (user && !emailMatches(invite.email, user.email)) {
    return screen(
      "Zalogowano na inny adres",
      <>
        <p>
          Jesteś zalogowany(-a) jako {user.email}, a zaproszenie jest dla {maskEmail(invite.email)}. Wyloguj się i otwórz
          link ponownie.
        </p>
        <form action={signOut} className="mt-2 flex flex-col">
          <Button type="submit" variant="outline" size="lg">
            Wyloguj
          </Button>
        </form>
      </>,
      { icon: UserX, tone: "warning" },
      eyebrow,
    );
  }

  if (user) {
    return screen(
      "Dołącz do zespołu",
      <>
        {roleInfo}
        <AcceptInviteButton token={token} />
      </>,
      { icon: UsersRound, tone: "primary" },
      eyebrow,
    );
  }

  return screen(
    "Zaproszenie do zespołu",
    <>
      {roleInfo}
      <p>Wyślemy jednorazowy link logowania na {maskEmail(invite.email)}. Po kliknięciu wrócisz tutaj i dołączysz do zespołu.</p>
      <InviteLoginButton token={token} />
    </>,
    { icon: Mail, tone: "primary" },
    eyebrow,
  );
}
