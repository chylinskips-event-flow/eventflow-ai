import { sendAppEmail } from "@/lib/email/send";
import { emailDetails, emailNotice, emailText, emailTheme, escapeHtml, renderEmail, type EmailLogo } from "@/lib/email/layout";
import { loadEmailLogo, logoAttachments } from "@/lib/email/logo";
import { createAdminClient } from "@/lib/supabase/admin";
import { TransientDbError } from "@/lib/db-errors";
import { formatDateTime } from "@/lib/format";
import { cancelledSummary, type StoredRegistrationTerms } from "@/lib/no-show-core";
import { readRegistrationTerms } from "@/lib/registration-terms";

// Do uczestnika: potwierdzenie, że odwołał rezerwację — kiedy i czy w terminie bezpłatnego odwołania.
// Wysyłka przez kolejkę maili (rodzaj attendee_cancelled, src/lib/email/outbox.ts).

export type AttendeeCancelledInfo = {
  firstName: string;
  eventName: string;
  primaryColor?: string | null;
  /** Data odwołania, już sformatowana w strefie wydarzenia. */
  cancelledAt: string;
  /** Ta sama data (ISO) — do porównania z terminem. */
  cancelledAtIso?: string | null;
  terms: StoredRegistrationTerms | null;
};

export function buildAttendeeCancelledEmail(
  info: AttendeeCancelledInfo,
  logo: EmailLogo | null = null,
): { subject: string; html: string } {
  const e = escapeHtml;
  const late = info.terms?.lateCancel === true;
  const name = info.firstName.trim();
  const html = renderEmail({
    title: e(info.eventName),
    eyebrow: "Odwołanie rezerwacji",
    logo,
    theme: emailTheme(info.primaryColor),
    heading: name ? `Witaj, ${e(name)}!` : "Witaj!",
    contentHtml: [
      emailText(`Potwierdzamy odwołanie Twojej rezerwacji na ${e(info.eventName)}. Bilet i kod QR przestały działać.`),
      emailNotice(e(cancelledSummary(late, info.terms, info.cancelledAtIso)), late ? "warning" : "info"),
      emailDetails([
        ["Wydarzenie", e(info.eventName)],
        ["Data odwołania", e(info.cancelledAt)],
      ]),
      emailText("Jeśli zmienisz zdanie, możesz zapisać się ponownie, o ile rejestracja jest jeszcze otwarta.", { margin: "0" }),
    ].join("\n      "),
  });
  return { subject: `Rezerwacja odwołana: ${info.eventName}`, html };
}

export type CancelledDeliveryOutcome = { status: "sent" } | { status: "cancelled"; reason: string };

/**
 * Wysyłka z kolejki: dane czytane w chwili wysyłki. Osoba zatwierdzona ponownie przez organizatora
 * (cancelled_at wyczyszczone) nie dostaje maila. Błąd odczytu → TransientDbError (do ponowienia).
 */
export async function deliverAttendeeCancelledEmail(
  job: { eventId: string; attendeeId: string; to: string; firstName: string },
  idempotencyKey?: string,
): Promise<CancelledDeliveryOutcome> {
  const admin = createAdminClient();
  const { data: attendee, error: attendeeError } = await admin
    .from("attendees")
    .select("event_id, status, cancelled_at")
    .eq("id", job.attendeeId)
    .maybeSingle();
  if (attendeeError) throw new TransientDbError("outbox cancelled attendee", attendeeError.code);
  if (!attendee) return { status: "cancelled", reason: "attendee_deleted" };
  if (attendee.event_id !== job.eventId) return { status: "cancelled", reason: "event_mismatch" };
  if (attendee.status !== "rejected" || !attendee.cancelled_at) return { status: "cancelled", reason: "status_changed" };

  const { data: event, error: eventError } = await admin
    .from("events")
    .select("id, name, logo_url, primary_color, timezone")
    .eq("id", job.eventId)
    .maybeSingle();
  if (eventError) throw new TransientDbError("outbox cancelled event", eventError.code);
  if (!event) return { status: "cancelled", reason: "event_deleted" };

  const terms = await readRegistrationTerms(job.attendeeId, job.eventId);
  const eventName = event.name as string;
  const brand = await loadEmailLogo(event.logo_url as string | null, eventName);
  const { subject, html } = buildAttendeeCancelledEmail(
    {
      firstName: job.firstName,
      eventName,
      primaryColor: event.primary_color as string | null,
      cancelledAt:
        formatDateTime(attendee.cancelled_at as string, (event.timezone as string | null) || "Europe/Warsaw") ?? "",
      cancelledAtIso: attendee.cancelled_at as string,
      terms,
    },
    brand?.logo,
  );
  await sendAppEmail(
    { to: job.to, subject, html, eventId: event.id as string, attachments: logoAttachments(brand) },
    { idempotencyKey },
  );
  return { status: "sent" };
}
