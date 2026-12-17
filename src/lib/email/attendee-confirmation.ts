import QRCode from "qrcode";
import type { Event } from "@/lib/events";
import { getTemplate, applyVariables, applySubjectVariables } from "@/lib/message-templates";
import { sendAppEmail } from "@/lib/email/send";
import { buildEventApexUrl } from "@/lib/event-url";
import { QR_CONTENT_ID, emailTheme } from "@/lib/email/layout";
import { loadEmailLogo, logoAttachments } from "@/lib/email/logo";

export async function sendAttendeeConfirmationEmail(params: {
  to: string;
  firstName: string;
  event: Event;
  qrCodeToken: string;
  checkInToken?: string;
  origin: string;
  templateType?: "registration_confirmed" | "registration_approved";
  /** Klucz idempotencji Resend (kolejka maili: `outbox/<id>`) — ponowienie nie zdubluje maila. */
  idempotencyKey?: string;
}) {
  const {
    to,
    firstName,
    event,
    qrCodeToken,
    checkInToken,
    origin,
    templateType = "registration_confirmed",
    idempotencyKey,
  } = params;

  const accessUrl = `${buildEventApexUrl(event.slug, origin)}/a/${qrCodeToken}`;
  // Jeden kod QR: wejście na wydarzenie (check_in_token — ten sam, co skanuje recepcja i co
  // uczestnik widzi w panelu). Panel otwiera przycisk/link w treści. Obraz osadzony inline
  // przez Content-ID (cid:qr-code w szablonie) — wyświetla się bez wczytywania obrazów
  // z zewnątrz; ten sam plik jest jedynym załącznikiem.
  const qrPngBuffer = await QRCode.toBuffer(checkInToken ?? accessUrl, {
    type: "png",
    width: 400,
    margin: 2,
  });

  const brand = await loadEmailLogo(event.logo_url, event.name);
  const template = await getTemplate(event.id, templateType, emailTheme(event.primary_color), brand?.logo);
  const vars = { imię: firstName, nazwa_eventu: event.name, "link_dostępu": accessUrl };
  const subject = applySubjectVariables(template.subject ?? "", vars);
  const html = applyVariables(template.body, vars);

  await sendAppEmail({
    to,
    subject,
    html,
    eventId: event.id,
    attachments: [
      { filename: "kod-qr-wejscie.png", content: qrPngBuffer, contentId: QR_CONTENT_ID },
      ...logoAttachments(brand),
    ],
  }, { idempotencyKey });
}

export async function sendAttendeePendingApprovalEmail(params: {
  to: string;
  firstName: string;
  event: Event;
  idempotencyKey?: string;
}) {
  const { to, firstName, event, idempotencyKey } = params;

  const brand = await loadEmailLogo(event.logo_url, event.name);
  const template = await getTemplate(event.id, "registration_pending", emailTheme(event.primary_color), brand?.logo);
  const vars = { imię: firstName, nazwa_eventu: event.name, "link_dostępu": "" };
  const subject = applySubjectVariables(template.subject ?? "", vars);
  const html = applyVariables(template.body, vars);

  await sendAppEmail({ to, subject, html, eventId: event.id, attachments: logoAttachments(brand) }, { idempotencyKey });
}

export async function sendAttendeeRejectedEmail(params: {
  to: string;
  firstName: string;
  event: Event;
  idempotencyKey?: string;
}) {
  const { to, firstName, event, idempotencyKey } = params;

  const brand = await loadEmailLogo(event.logo_url, event.name);
  const template = await getTemplate(event.id, "registration_rejected", emailTheme(event.primary_color), brand?.logo);
  const vars = { imię: firstName, nazwa_eventu: event.name, "link_dostępu": "" };
  const subject = applySubjectVariables(template.subject ?? "", vars);
  const html = applyVariables(template.body, vars);

  await sendAppEmail({ to, subject, html, eventId: event.id, attachments: logoAttachments(brand) }, { idempotencyKey });
}
