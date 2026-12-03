import { sendAppEmail } from "@/lib/email/send";
import { buildEventApexUrl } from "@/lib/event-url";
import { formatDate } from "@/lib/format";
import {
  emailButton,
  emailFallbackLink,
  emailSmallPrint,
  emailText,
  emailTheme,
  escapeHtml,
  renderEmail,
  type EmailLogo,
} from "@/lib/email/layout";
import { loadEmailLogo, logoAttachments } from "@/lib/email/logo";

export function buildAttendeeAccessUrl(slug: string, qrCodeToken: string, origin: string): string {
  return `${buildEventApexUrl(slug, origin)}/a/${qrCodeToken}`;
}

export type AccessLinkEntry = {
  firstName: string | null;
  lastName: string | null;
  /** Data rejestracji, już sformatowana (strefa wydarzenia). */
  registeredAt: string | null;
  accessUrl: string;
};

const FONT = "font-family: Arial, Helvetica, sans-serif;";
const BORDER = "#e5e7eb";

function fullName(entry: AccessLinkEntry): string {
  return [entry.firstName, entry.lastName].map((v) => v?.trim()).filter(Boolean).join(" ");
}

export function buildAttendeeAccessLinkEmail(params: {
  eventName: string;
  entries: AccessLinkEntry[];
  /** Kolor wydarzenia (primary_color) — akcent maila. */
  accentColor?: string | null;
  logo?: EmailLogo | null;
}): { subject: string; html: string } {
  const event = escapeHtml(params.eventName);
  const theme = emailTheme(params.accentColor);
  const [first] = params.entries;
  const multiple = params.entries.length > 1;
  const name = !multiple ? first.firstName?.trim() : null;
  const heading = name ? `Witaj, ${escapeHtml(name)}!` : "Witaj!";

  // Jeden rekord: przycisk + link awaryjny. Kilka rekordów na ten sam adres: lista — każdy
  // z imieniem, nazwiskiem, datą rejestracji, własnym przyciskiem i linkiem awaryjnym.
  const content = multiple
    ? [
        emailText(
          `Ktoś (prawdopodobnie Ty) poprosił o link do panelu uczestnika wydarzenia <strong>${event}</strong>. Na ten adres e-mail jest zarejestrowanych kilka osób — każda ma własny panel:`,
        ),
        ...params.entries.map((entry) => {
          const url = escapeHtml(entry.accessUrl);
          const date = entry.registeredAt
            ? `<br><span style="font-size: 13px; color: #6b7280;">Rejestracja: ${escapeHtml(entry.registeredAt)}</span>`
            : "";
          return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin: 16px 0; border: 1px solid ${BORDER}; border-radius: 12px;">
        <tr>
          <td style="padding: 20px; ${FONT} font-size: 15px; line-height: 22px; color: #111827;">
            <strong style="font-size: 16px;">${escapeHtml(fullName(entry) || "Uczestnik")}</strong>${date}
            ${emailButton("Otwórz panel", url, theme)}
            ${emailFallbackLink(url, theme)}
          </td>
        </tr>
      </table>`;
        }),
      ]
    : [
        emailText(
          `Ktoś (prawdopodobnie Ty) poprosił o link do Twojego panelu uczestnika wydarzenia <strong>${event}</strong>. Otwórz go na urządzeniu, którego chcesz używać na wydarzeniu.`,
        ),
        emailButton("Otwórz mój panel", escapeHtml(first.accessUrl), theme),
        emailFallbackLink(escapeHtml(first.accessUrl), theme),
      ];

  const note = multiple
    ? "To te same osobiste linki, które przyszły w mailach po rejestracji — nie przekazuj ich innym osobom. Jeśli to nie Ty, zignoruj tę wiadomość."
    : "To ten sam osobisty link, który przyszedł w mailu po rejestracji — nie przekazuj go innym osobom. Jeśli to nie Ty, zignoruj tę wiadomość.";

  const html = renderEmail({
    title: event,
    eyebrow: "Link do panelu uczestnika",
    heading,
    theme,
    logo: params.logo,
    contentHtml: [...content, emailSmallPrint(note)].join("\n      "),
  });

  return { subject: `Twój link do wydarzenia ${params.eventName}`, html };
}

/** „Wejdź ponownie” — jeden mail z linkiem (lub listą linków) do panelu uczestnika (stały token z rejestracji). */
export async function sendAttendeeAccessLinkEmail(params: {
  to: string;
  eventName: string;
  eventSlug: string;
  eventTimezone?: string | null;
  eventPrimaryColor?: string | null;
  eventLogoUrl?: string | null;
  eventId?: string | null;
  attendees: {
    first_name: string | null;
    last_name: string | null;
    qr_code_token: string;
    created_at: string;
  }[];
  origin: string;
}) {
  const brand = await loadEmailLogo(params.eventLogoUrl, params.eventName);
  const { subject, html } = buildAttendeeAccessLinkEmail({
    eventName: params.eventName,
    accentColor: params.eventPrimaryColor,
    logo: brand?.logo,
    entries: params.attendees.map((a) => ({
      firstName: a.first_name,
      lastName: a.last_name,
      registeredAt: formatDate(a.created_at, params.eventTimezone),
      accessUrl: buildAttendeeAccessUrl(params.eventSlug, a.qr_code_token, params.origin),
    })),
  });
  await sendAppEmail({ to: params.to, subject, html, eventId: params.eventId, attachments: logoAttachments(brand) });
}
