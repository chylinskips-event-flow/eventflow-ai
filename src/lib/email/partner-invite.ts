import { sendAppEmail } from "@/lib/email/send";
import { emailButton, emailFallbackLink, emailSmallPrint, emailText, escapeHtml, renderEmail, type EmailLogo } from "@/lib/email/layout";
import { loadEmailLogo, logoAttachments } from "@/lib/email/logo";

/** Zaproszenie do panelu partnera — link prowadzi na stronę zaproszenia (logowanie magic link). */
export function buildPartnerInviteEmail(params: {
  partnerName: string;
  eventName: string;
  inviteUrl: string;
  logo?: EmailLogo | null;
}): { subject: string; html: string } {
  const partner = escapeHtml(params.partnerName);
  const event = escapeHtml(params.eventName);
  const url = escapeHtml(params.inviteUrl);
  const html = renderEmail({
    title: event,
    eyebrow: "Zaproszenie do panelu partnera",
    heading: "Zaproszenie do panelu partnera",
    logo: params.logo,
    contentHtml: [
      emailText(
        `Organizator wydarzenia <strong>${event}</strong> zaprasza firmę <strong>${partner}</strong> do panelu partnera wydarzenia.`,
      ),
      emailText(
        "W panelu uzupełnisz wizytówkę firmy, ofertę dla uczestników i materiały do pobrania. Zmiany pojawią się na stronie wydarzenia po akceptacji organizatora.",
      ),
      emailButton("Przyjmij zaproszenie", url),
      emailFallbackLink(url),
      emailSmallPrint(
        "Logowanie bez hasła — wyślemy jednorazowy link na ten adres e-mail. Zaproszenie jest ważne 14 dni. Jeśli nie spodziewasz się tej wiadomości, zignoruj ją.",
      ),
    ].join("\n      "),
  });
  return { subject: `Zaproszenie do panelu partnera — ${params.eventName}`, html };
}

export async function sendPartnerInviteEmail(params: {
  to: string;
  partnerName: string;
  eventName: string;
  inviteUrl: string;
  eventLogoUrl?: string | null;
  eventId?: string | null;
}) {
  const brand = await loadEmailLogo(params.eventLogoUrl, params.eventName);
  const { subject, html } = buildPartnerInviteEmail({ ...params, logo: brand?.logo });
  await sendAppEmail({ to: params.to, subject, html, eventId: params.eventId, attachments: logoAttachments(brand) });
}
