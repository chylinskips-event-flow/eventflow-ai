import type { FollowupContact } from "@/lib/contact-requests";
import { sendAppEmail } from "@/lib/email/send";
import { emailList, emailText, emailTheme, escapeHtml, renderEmail, type EmailLogo, type EmailTheme } from "@/lib/email/layout";
import { loadEmailLogo, logoAttachments } from "@/lib/email/logo";

function contactRow(contact: FollowupContact, theme: EmailTheme): string {
  const name = [contact.first_name, contact.last_name].filter(Boolean).join(" ") || "Uczestnik";
  const role = [contact.job_title, contact.company].filter(Boolean).join(" · ");
  const block = "display: block; margin-top: 2px; font-size: 13px; line-height: 19px;";

  // Każdy fragment jako blok w jednej komórce tabeli — bez flexa, który w wielu
  // klientach pocztowych nie działa.
  const parts: string[] = [`<strong style="font-size: 15px; color: #111827;">${escapeHtml(name)}</strong>`];
  if (role) parts.push(`<span style="${block} color: #6b7280;">${escapeHtml(role)}</span>`);
  if (contact.email) {
    const safe = escapeHtml(contact.email);
    parts.push(`<a href="mailto:${safe}" style="${block} color: ${theme.link}; text-decoration: none; font-weight: bold;">${safe}</a>`);
  }
  if (contact.note) {
    parts.push(`<span style="${block} color: #6b7280; font-style: italic;">„${escapeHtml(contact.note)}”</span>`);
  }
  return parts.join("");
}

export function buildPostEventFollowupEmail(params: {
  firstName: string | null;
  eventName: string;
  contacts: FollowupContact[];
  primaryColor?: string | null;
  logo?: EmailLogo | null;
}): { subject: string; html: string } {
  const theme = emailTheme(params.primaryColor);
  const event = escapeHtml(params.eventName);
  const html = renderEmail({
    title: event,
    eyebrow: "Twoje kontakty z wydarzenia",
    heading: params.firstName ? `Cześć, ${escapeHtml(params.firstName)}!` : "Cześć!",
    theme,
    logo: params.logo,
    contentHtml: [
      emailText(
        `Dziękujemy za udział w wydarzeniu <strong>${event}</strong>! Oto kontakty wymienione podczas wydarzenia — napisz do tych osób, póki rozmowy są świeże.`,
      ),
      emailList(params.contacts.map((c) => contactRow(c, theme))),
      emailText("Krótka wiadomość „miło było poznać” potrafi zamienić przypadkowe spotkanie w trwałą znajomość. Powodzenia!", {
        muted: true,
        small: true,
        margin: "0",
      }),
    ].join("\n      "),
  });
  return { subject: `Twoje kontakty z ${params.eventName}`, html };
}

/**
 * Mail podsumowujący nawiązane kontakty, wysyłany dzień po evencie.
 * Rzuca wyjątek przy błędzie Resend — wywołujący (cron) łapie per-adresat,
 * żeby jeden błąd (np. sandbox blokujący obcy adres) nie przerwał reszty.
 */
export async function sendPostEventFollowupEmail(params: {
  to: string;
  firstName: string | null;
  eventName: string;
  contacts: FollowupContact[];
  primaryColor?: string | null;
  logoUrl?: string | null;
  eventId?: string | null;
}) {
  const brand = await loadEmailLogo(params.logoUrl, params.eventName);
  const { subject, html } = buildPostEventFollowupEmail({ ...params, logo: brand?.logo });
  await sendAppEmail({ to: params.to, subject, html, eventId: params.eventId, attachments: logoAttachments(brand) });
}
