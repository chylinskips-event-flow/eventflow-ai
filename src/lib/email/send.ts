import { Resend } from "resend";
import { EMAIL_REPLY_TO, applyEmailRedirect, getFromAddress, getResendApiKey } from "@/lib/email/config";
import { eventBranding, fromWithDisplayName, stripPlatformFooter } from "@/lib/platform-branding";

type Attachment = { filename: string; content: Buffer; contentId?: string };

/**
 * Wspólna wysyłka wszystkich maili aplikacyjnych: nadawca z RESEND_FROM, replyTo, klient Resend.
 * Rzuca wyjątek przy braku konfiguracji lub błędzie Resend — wywołujący decyduje, co dalej.
 */
export async function sendAppEmail(params: {
  to: string;
  subject: string;
  html: string;
  attachments?: Attachment[];
  /** Wydarzenie, którego dotyczy mail — przy white-label: nadawca z nazwą wydarzenia, bez stopki platformy. */
  eventId?: string | null;
  /** Adres odpowiedzi (domyślnie kontakt Eventro). */
  replyTo?: string;
}) {
  let from = getFromAddress();
  let html = params.html;
  if (params.eventId) {
    const branding = await safeEventBranding(params.eventId);
    if (branding.hidden) {
      html = stripPlatformFooter(html);
      if (branding.eventName) from = fromWithDisplayName(from, branding.eventName);
    }
  }
  const { to, subject } = applyEmailRedirect(params.to, params.subject);
  const { error } = await new Resend(getResendApiKey()).emails.send({
    from,
    replyTo: params.replyTo ?? EMAIL_REPLY_TO,
    to,
    subject,
    html,
    ...(params.attachments?.length ? { attachments: params.attachments } : {}),
  });
  if (error) throw new Error(`Resend error (from ${from}): ${error.message}`);
}

/** Błąd odczytu ustawień marki nie może zablokować wysyłki — wtedy mail z oznaczeniami Eventro. */
async function safeEventBranding(eventId: string): Promise<{ hidden: boolean; eventName: string | null }> {
  try {
    return await eventBranding(eventId);
  } catch (err) {
    console.error("[email] branding read failed:", err instanceof Error ? err.message : err);
    return { hidden: false, eventName: null };
  }
}
