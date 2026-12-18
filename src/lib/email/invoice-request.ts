import { sendAppEmail } from "@/lib/email/send";
import {
  emailButton,
  emailDetails,
  emailFallbackLink,
  emailNotice,
  emailText,
  escapeHtml,
  renderEmail,
  type EmailLogo,
} from "@/lib/email/layout";
import { loadEmailLogo, logoAttachments } from "@/lib/email/logo";
import { formatPrice } from "@/lib/tickets";
import { formatDateTime } from "@/lib/format";
import {
  formatNip,
  invoiceAddressLines,
  invoiceBuyerTypeLabel,
  isInvoiceableOrderStatus,
  parseStoredInvoiceData,
  type InvoiceDataV1,
} from "@/lib/invoice-request-core";
import { createAdminClient } from "@/lib/supabase/admin";
import { getOrganizerEmail } from "@/lib/booth-requests";
import { TransientDbError } from "@/lib/db-errors";

// Do organizatora: kupujący poprosił o fakturę za opłacony bilet. Eventro faktury nie wystawia —
// organizator wystawia ją w swoim programie księgowym, wysyła nabywcy i oznacza w panelu.
// Wysyłka przez kolejkę maili (rodzaj order_invoice_request, src/lib/email/outbox.ts).

export type InvoiceRequestInfo = {
  eventName: string;
  eventLogoUrl?: string | null;
  invoice: InvoiceDataV1;
  ticketNames: string[];
  amount: number; // grosze, brutto
  currency: string;
  /** Data płatności, już sformatowana w strefie wydarzenia. */
  paidAt: string | null;
  sessionId: string;
  p24OrderId: string | null;
  status: string;
  /** Link do zamówień wydarzenia w panelu organizatora. */
  panelUrl: string;
};

export function buildInvoiceRequestEmail(info: InvoiceRequestInfo, logo: EmailLogo | null = null): { subject: string; html: string } {
  const e = (v: string) => escapeHtml(v);
  const d = info.invoice;
  const buyer = [
    `<strong>${e(d.name)}</strong>`,
    d.nip ? `NIP: ${e(formatNip(d.nip))}` : null,
    ...invoiceAddressLines(d).map(e),
  ]
    .filter(Boolean)
    .join("<br>");
  const statusNotice =
    info.status === "paid_overbooked"
      ? emailNotice(
          "<strong>Uwaga: bilet nie został wystawiony</strong> (brak miejsca albo kupujący był już zarejestrowany). Jeśli zwrócisz płatność, faktura nie jest potrzebna.",
          "warning",
        )
      : info.status === "refunded"
        ? emailNotice("<strong>Uwaga: zamówienie zostało już zwrócone.</strong> Jeśli faktura była wystawiona, wystaw korektę.", "warning")
        : "";
  const html = renderEmail({
    title: e(info.eventName),
    eyebrow: "Płatności",
    logo,
    heading: "Kupujący prosi o fakturę",
    contentHtml: [
      emailText(
        "Przelewy24 potwierdziły płatność za bilet, a kupujący poprosił o fakturę. Wystaw ją w swoim programie księgowym i wyślij na adres podany poniżej — Eventro nie wystawia faktur w Twoim imieniu.",
      ),
      statusNotice,
      emailDetails([
        ["Nabywca", `${e(invoiceBuyerTypeLabel(d.type))}<br>${buyer}`],
        ["E-mail do faktury", e(d.email)],
        ["Kwota brutto", `<strong>${e(formatPrice(info.amount, info.currency))}</strong>`],
        ["Data płatności", e(info.paidAt ?? "—")],
        ["Bilet", e(info.ticketNames.join(", ") || "—")],
        ["Wydarzenie", e(info.eventName)],
        ["Numer zamówienia", e(info.sessionId)],
        ...(info.p24OrderId ? ([["Numer transakcji Przelewy24", e(info.p24OrderId)]] as [string, string][]) : []),
      ]),
      emailText(
        info.status === "paid"
          ? "Po wystawieniu oznacz fakturę w panelu jako wystawioną — lista „Do zafakturowania” pokaże, co zostało."
          : "Po wystawieniu faktury oznacz ją w panelu przy tym zamówieniu jako wystawioną.",
      ),
      emailButton("Otwórz zamówienia", info.panelUrl),
      emailFallbackLink(info.panelUrl),
    ]
      .filter(Boolean)
      .join("\n      "),
  });
  return { subject: `Prośba o fakturę: ${info.eventName}`, html };
}

export async function sendInvoiceRequestEmail(
  to: string,
  info: InvoiceRequestInfo,
  eventId: string,
  idempotencyKey?: string,
): Promise<void> {
  const brand = await loadEmailLogo(info.eventLogoUrl, info.eventName);
  const { subject, html } = buildInvoiceRequestEmail(info, brand?.logo);
  await sendAppEmail({ to, subject, html, eventId, attachments: logoAttachments(brand) }, idempotencyKey ? { idempotencyKey } : {});
}

export type InvoiceDeliveryOutcome = { status: "sent" } | { status: "cancelled"; reason: string };

/**
 * Filtr listy zamówień w linku z maila: „Do zafakturowania” obejmuje tylko opłacone z biletem —
 * zamówienie bez biletu albo zwrócone otwieramy w filtrze, w którym rzeczywiście jest.
 */
export function invoicePanelFilter(status: string): string {
  if (status === "refunded") return "refunded";
  if (status === "paid_overbooked") return "paid";
  return "faktury";
}

/**
 * Wysyłka z kolejki: dane zamówienia, wydarzenia i adres organizatora czytane w chwili wysyłki
 * (aktualny status, aktualny adres). Błąd odczytu z bazy → TransientDbError (do ponowienia).
 */
export async function deliverInvoiceRequestEmail(
  job: { orderId: string; eventId: string; origin: string },
  idempotencyKey?: string,
): Promise<InvoiceDeliveryOutcome> {
  const admin = createAdminClient();
  const { data: order, error: orderError } = await admin
    .from("orders")
    .select("id, event_id, status, total_amount, currency, paid_at, p24_session_id, p24_order_id, invoice_data, order_items(ticket_type_id, quantity)")
    .eq("id", job.orderId)
    .maybeSingle();
  if (orderError) throw new TransientDbError("outbox invoice order", orderError.code);
  if (!order) return { status: "cancelled", reason: "order_deleted" };
  if (order.event_id !== job.eventId) return { status: "cancelled", reason: "event_mismatch" };
  if (!isInvoiceableOrderStatus(order.status as string)) return { status: "cancelled", reason: "status_changed" };
  const invoice = parseStoredInvoiceData(order.invoice_data);
  if (!invoice) return { status: "cancelled", reason: "no_invoice_data" };

  const { data: event, error: eventError } = await admin
    .from("events")
    .select("id, name, logo_url, timezone, organization_id")
    .eq("id", job.eventId)
    .maybeSingle();
  if (eventError) throw new TransientDbError("outbox invoice event", eventError.code);
  if (!event) return { status: "cancelled", reason: "event_deleted" };

  const items = (order.order_items ?? []) as { ticket_type_id: string; quantity: number }[];
  const typeIds = [...new Set(items.map((i) => i.ticket_type_id))];
  let ticketNames: string[] = [];
  if (typeIds.length > 0) {
    const { data: types, error: typesError } = await admin.from("ticket_types").select("id, name").in("id", typeIds);
    if (typesError) throw new TransientDbError("outbox invoice ticket types", typesError.code);
    const names = new Map((types ?? []).map((t) => [t.id as string, t.name as string]));
    ticketNames = items.map((i) => `${i.quantity > 1 ? `${i.quantity}× ` : ""}${names.get(i.ticket_type_id) ?? "Usunięty typ"}`);
  }

  const to = await getOrganizerEmail(event.organization_id as string);
  if (!to) return { status: "cancelled", reason: "no_organizer_email" };

  const base = (process.env.NEXT_PUBLIC_APP_URL || job.origin).replace(/\/$/, "");
  await sendInvoiceRequestEmail(
    to,
    {
      eventName: event.name as string,
      eventLogoUrl: event.logo_url as string | null,
      invoice,
      ticketNames,
      amount: order.total_amount as number,
      currency: (order.currency as string | null) ?? "PLN",
      paidAt: formatDateTime(order.paid_at as string | null, event.timezone as string | null),
      sessionId: order.p24_session_id as string,
      p24OrderId: (order.p24_order_id as string | null) ?? null,
      status: order.status as string,
      panelUrl: `${base}/admin/events/${event.id}/tickets?tab=zamowienia&filtr=${invoicePanelFilter(order.status as string)}`,
    },
    event.id as string,
    idempotencyKey,
  );
  return { status: "sent" };
}
