import { sendAppEmail } from "@/lib/email/send";
import { emailButton, emailFallbackLink, emailSmallPrint, emailText, escapeHtml, renderEmail } from "@/lib/email/layout";
import { ORG_ROLE_LABEL, type InvitableRole } from "@/lib/org-roles";
import { TEAM_INVITE_TTL_DAYS } from "@/lib/team-core";

const ROLE_WORK: Record<InvitableRole, string> = {
  organizer: "Będziesz mieć dostęp do wszystkich wydarzeń organizacji: strony, agendy, biletów, uczestników i partnerów.",
  reception: "Będziesz mieć dostęp do recepcji wydarzeń organizacji: wpuszczanie uczestników i druk identyfikatorów.",
};

/** Zaproszenie do zespołu organizacji — link prowadzi na stronę zaproszenia (logowanie bez hasła). */
export function buildTeamInviteEmail(params: {
  organizationName: string;
  inviterEmail: string | null;
  role: InvitableRole;
  inviteUrl: string;
  /** Dostęp tylko do tych wydarzeń (null — wszystkie wydarzenia organizacji). */
  eventNames?: string[] | null;
}): { subject: string; html: string } {
  const org = escapeHtml(params.organizationName);
  const url = escapeHtml(params.inviteUrl);
  const who = params.inviterEmail ? `${escapeHtml(params.inviterEmail)} zaprasza Cię` : "Zapraszamy Cię";
  const html = renderEmail({
    title: org,
    eyebrow: "Zaproszenie do zespołu",
    heading: `Dołącz do zespołu ${org}`,
    contentHtml: [
      emailText(`${who} do zespołu organizacji <strong>${org}</strong> w Eventro jako: <strong>${ORG_ROLE_LABEL[params.role]}</strong>.`),
      emailText(ROLE_WORK[params.role]),
      ...(params.eventNames?.length
        ? [emailText(`Dostęp obejmuje wydarzenia: <strong>${params.eventNames.map(escapeHtml).join(", ")}</strong>.`)]
        : []),
      emailButton("Przyjmij zaproszenie", url),
      emailFallbackLink(url),
      emailSmallPrint(
        `Logowanie bez hasła: wyślemy jednorazowy link na ten adres e-mail. Zaproszenie jest ważne ${TEAM_INVITE_TTL_DAYS} dni. Jeśli nie spodziewasz się tej wiadomości, zignoruj ją.`,
      ),
    ].join("\n      "),
  });
  return { subject: `Zaproszenie do zespołu: ${params.organizationName}`, html };
}

export async function sendTeamInviteEmail(params: {
  to: string;
  organizationName: string;
  inviterEmail: string | null;
  role: InvitableRole;
  inviteUrl: string;
  eventNames?: string[] | null;
}) {
  const { subject, html } = buildTeamInviteEmail(params);
  await sendAppEmail({ to: params.to, subject, html });
}
