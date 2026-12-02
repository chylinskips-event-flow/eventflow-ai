import Link from "next/link";
import { redirect } from "next/navigation";
import { getAuthUser, getInviteByToken, getPartnerAccountStatus } from "@/lib/partner-portal";
import { maskEmail } from "@/lib/partner-portal-core";
import { getCurrentTimestamp } from "@/lib/format";
import { CheckCircle2, Clock, Mail, MailX, UserX, type LucideIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { StatusScreen } from "@/components/status-screen";
import { signOutPartner } from "../../actions";
import { InviteLoginButton } from "./invite-login-button";
import { PartnerAccessRevoked } from "../../access-revoked";

export default async function PartnerInvitePage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const [invite, user] = await Promise.all([getInviteByToken(token), getAuthUser()]);

  const shell = (
    title: string,
    body: React.ReactNode,
    description?: string,
    look: { icon: LucideIcon; tone?: "neutral" | "primary" | "warning" | "danger" } = { icon: MailX },
  ) => (
    <StatusScreen icon={look.icon} tone={look.tone} title={title} eyebrow={description}>
      {body}
    </StatusScreen>
  );

  // Stary link po unieważnieniu, z aktywną sesją: jasny komunikat zamiast ogólnego „nieaktualne”.
  if (!invite && user && (await getPartnerAccountStatus(user)) === "revoked") {
    return <PartnerAccessRevoked email={user.email} />;
  }

  if (!invite) {
    return shell(
      "Zaproszenie nieaktualne",
      <p>
        Link jest nieprawidłowy albo zaproszenie zostało unieważnione. Poproś organizatora o nowe.
      </p>,
    );
  }

  const { access, partnerName, event } = invite;
  if (user && access.user_id === user.id) redirect(`/partner/${access.partner_id}`);
  if (user && user.email === access.email) redirect("/partner");

  const description = `${partnerName} · ${event.name}`;
  if (access.user_id) {
    return shell(
      "Zaproszenie zostało już przyjęte",
      <Button asChild size="lg" className="mt-2"><Link href="/partner/login">Zaloguj się</Link></Button>,
      description,
      { icon: CheckCircle2, tone: "primary" },
    );
  }
  if (new Date(access.invite_expires_at).getTime() <= getCurrentTimestamp()) {
    return shell(
      "Zaproszenie wygasło",
      <p>Poproś organizatora wydarzenia o ponowne wysłanie zaproszenia.</p>,
      description,
      { icon: Clock, tone: "warning" },
    );
  }
  if (user) {
    return shell(
      "Zalogowano na inny adres",
      <>
        <p>
          Jesteś zalogowany(-a) jako {user.email}, a zaproszenie jest dla {maskEmail(access.email)}.
          Wyloguj się i otwórz link ponownie.
        </p>
        <p className="rounded-xl bg-muted px-3 py-2">
          Podpowiedź: otwórz link w oknie prywatnym lub wyloguj się.
        </p>
        <form action={signOutPartner} className="mt-2 flex flex-col">
          <Button type="submit" variant="outline" size="lg">Wyloguj</Button>
        </form>
      </>,
      description,
      { icon: UserX, tone: "warning" },
    );
  }

  return shell(
    "Zaproszenie do panelu partnera",
    <>
      <p className="text-foreground">
        Organizator wydarzenia <strong>{event.name}</strong> zaprasza firmę <strong>{partnerName}</strong> do
        panelu partnera: wizytówka, oferta dla uczestników i materiały do pobrania.
      </p>
      <p>
        Wyślemy jednorazowy link logowania na {maskEmail(access.email)}. Po kliknięciu w link trafisz
        prosto do panelu.
      </p>
      <InviteLoginButton token={token} />
    </>,
    description,
    { icon: Mail, tone: "primary" },
  );
}
