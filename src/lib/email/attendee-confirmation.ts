import QRCode from "qrcode";
import type { Event } from "@/lib/events";
import { getTemplate, applyVariables, applySubjectVariables } from "@/lib/message-templates";
import { sendAppEmail } from "@/lib/email/send";
import { buildEventApexUrl } from "@/lib/event-url";
import { createAdminClient } from "@/lib/supabase/admin";
import {
  QR_CONTENT_ID,
  emailButton,
  emailFallbackLink,
  emailParagraphs,
  emailQrBlock,
  emailTheme,
  escapeHtml,
  renderEmail,
  type EmailLogo,
  type EmailTheme,
} from "@/lib/email/layout";
import { loadEmailLogo, logoAttachments } from "@/lib/email/logo";
import { loadCancelNote, withCancelNote } from "@/lib/email/cancel-note";

/** Organizator jako administrator danych w mailu z biletem partnera: nazwa i adres kontaktowy. */
export type OrganizerContact = { name: string | null; email: string | null };

const EMAIL_RE = /^[^\s@<>"]+@[^\s@<>"]+\.[^\s@<>"]+$/;

/**
 * Kontakt do organizatora (organizacja wydarzenia): adres rozliczeń, a gdy go brak — konto właściciela.
 * Błąd odczytu → puste pola (mail i tak wychodzi, z odesłaniem do strony wydarzenia).
 */
export async function getOrganizerContact(organizationId: string | null | undefined): Promise<OrganizerContact> {
  if (!organizationId) return { name: null, email: null };
  try {
    const admin = createAdminClient();
    const { data, error } = await admin
      .from("organizations")
      .select("name, billing_email, owner_user_id")
      .eq("id", organizationId)
      .maybeSingle();
    if (error || !data) {
      if (error) console.error("[attendee-confirmation] organizer read failed:", error.code ?? "unknown");
      return { name: null, email: null };
    }
    const org = data as { name?: string | null; billing_email?: string | null; owner_user_id?: string | null };
    let email = typeof org.billing_email === "string" && EMAIL_RE.test(org.billing_email.trim()) ? org.billing_email.trim() : null;
    if (!email && org.owner_user_id) {
      const { data: owner } = await admin.auth.admin.getUserById(org.owner_user_id);
      email = owner?.user?.email ?? null;
    }
    return { name: org.name?.trim() || null, email };
  } catch {
    console.error("[attendee-confirmation] organizer read threw");
    return { name: null, email: null };
  }
}

/** Domyślna treść maila z biletem partnera (zamiast „Potwierdzenia rejestracji”: osoba się nie rejestrowała). */
export const PARTNER_TICKET_TEMPLATE = {
  subject: "Bilet partnera: {nazwa_eventu}",
  eyebrow: "Bilet partnera",
  heading: "Witaj, {imię}!",
  main: "{partner} przekazał(a) Ci bilet na {nazwa_eventu}.",
  footer: "Pokaż ten kod przy wejściu na wydarzenie.",
} as const;

/** HTML maila z biletem partnera — ten sam układ co bilet uczestnika (QR inline, przycisk do panelu). */
export function buildPartnerTicketHtml(theme: EmailTheme, logo: EmailLogo | null): string {
  const t = PARTNER_TICKET_TEMPLATE;
  return renderEmail({
    title: "{nazwa_eventu}",
    eyebrow: t.eyebrow,
    heading: escapeHtml(t.heading),
    theme,
    logo,
    contentHtml: [
      emailParagraphs(t.main),
      emailQrBlock(escapeHtml(t.footer)),
      emailButton("Otwórz mój panel", "{link_dostępu}", theme),
      emailFallbackLink("{link_dostępu}", theme),
    ].join("\n      "),
  });
}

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
  /**
   * Bilet partnera: kto zgłosił osobę. Mail ma wtedy własny temat i treść („Bilet partnera”, nie
   * szablon rejestracji organizatora), dopisek o źródle danych z nazwą i kontaktem organizatora
   * (RODO, art. 14) i odpowiedź (replyTo) na adres organizatora.
   */
  partnerName?: string;
  /** Id uczestnika — do warunków udziału i linku „Odwołaj rezerwację” (cancel-note.ts); bez niego bez dopisku. */
  attendeeId?: string;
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
    partnerName,
    attendeeId,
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
  const theme = emailTheme(event.primary_color);
  let subject: string;
  let html: string;
  let replyTo: string | undefined;
  if (partnerName) {
    const vars = { imię: firstName, nazwa_eventu: event.name, "link_dostępu": accessUrl, partner: partnerName };
    const organizer = await getOrganizerContact(event.organization_id);
    subject = applySubjectVariables(PARTNER_TICKET_TEMPLATE.subject, vars);
    html = withPartnerNote(applyVariables(buildPartnerTicketHtml(theme, brand?.logo ?? null), vars), {
      partnerName,
      eventName: event.name,
      organizer,
      eventUrl: buildEventApexUrl(event.slug, origin),
    });
    replyTo = organizer.email ?? undefined;
  } else {
    const template = await getTemplate(event.id, templateType, theme, brand?.logo);
    const vars = { imię: firstName, nazwa_eventu: event.name, "link_dostępu": accessUrl };
    subject = applySubjectVariables(template.subject ?? "", vars);
    html = withCancelNote(
      applyVariables(template.body, vars),
      attendeeId ? await loadCancelNote({ event, attendeeId, qrCodeToken, origin }) : null,
    );
  }

  await sendAppEmail({
    to,
    subject,
    html,
    eventId: event.id,
    ...(replyTo ? { replyTo } : {}),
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
  /** Do dopisku z warunkami i linkiem „Odwołaj rezerwację” (cancel-note.ts); bez tego mail jak dotąd. */
  registration?: { attendeeId: string; qrCodeToken: string; origin: string };
}) {
  const { to, firstName, event, idempotencyKey, registration } = params;

  const brand = await loadEmailLogo(event.logo_url, event.name);
  const template = await getTemplate(event.id, "registration_pending", emailTheme(event.primary_color), brand?.logo);
  const vars = { imię: firstName, nazwa_eventu: event.name, "link_dostępu": "" };
  const subject = applySubjectVariables(template.subject ?? "", vars);
  const html = withCancelNote(
    applyVariables(template.body, vars),
    registration ? await loadCancelNote({ event, ...registration }) : null,
  );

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

/**
 * Bilet partnera: dopisek, kto zgłosił osobę, kto jest administratorem danych (organizator — nazwa
 * i kontakt) i skąd ma jej dane (obowiązek informacyjny RODO, art. 14 — dane zebrane nie od osoby).
 * Bez adresu organizatora — odesłanie do strony wydarzenia. Wstawiany przed </body>; bez </body> —
 * na końcu treści.
 */
export function withPartnerNote(
  html: string,
  p: { partnerName: string; eventName: string; organizer: OrganizerContact; eventUrl: string },
): string {
  const who = p.organizer.name
    ? `organizator wydarzenia ${escapeHtml(p.eventName)}: ${escapeHtml(p.organizer.name)}`
    : `organizator wydarzenia ${escapeHtml(p.eventName)}`;
  const email = p.organizer.email ? escapeHtml(p.organizer.email) : null;
  const contact = email
    ? `napisz do organizatora na <a href="mailto:${email}" style="color: #6b7280;">${email}</a> (albo odpowiedz na tę wiadomość) — usunie Twoje dane.`
    : `napisz do organizatora — kontakt znajdziesz na stronie wydarzenia: <a href="${escapeHtml(p.eventUrl)}" style="color: #6b7280;">${escapeHtml(p.eventUrl)}</a>.`;
  const note =
    `<p style="margin: 16px auto 0; max-width: 580px; padding: 0 12px; font-family: Arial, Helvetica, sans-serif; font-size: 13px; line-height: 20px; color: #6b7280; text-align: center;">` +
    `Bilet partnera: zgłosił Cię partner wydarzenia ${escapeHtml(p.partnerName)}, przekazując Twoje imię, nazwisko i adres e-mail. ` +
    `Administratorem tych danych jest ${who}. Dane służą do wydania biletu i wpuszczenia Cię na wydarzenie. ` +
    `Jeśli nie chcesz brać udziału, ${contact}</p>`;
  const at = html.toLowerCase().lastIndexOf("</body>");
  return at === -1 ? html + note : html.slice(0, at) + note + html.slice(at);
}
