import { sendAppEmail } from "@/lib/email/send";
import {
  emailBadge,
  emailButton,
  emailFallbackLink,
  emailList,
  emailNotice,
  emailSubheading,
  emailText,
  escapeHtml,
  renderEmail,
  type EmailBadgeTone,
  type EmailLogo,
} from "@/lib/email/layout";
import { loadEmailLogo, logoAttachments } from "@/lib/email/logo";
import {
  ITEM_STATUS,
  OTHER_NEEDS_LABEL,
  effectiveStatus,
  windowLabel,
  type ItemStatus,
  type RequestItem,
  type TimeWindow,
} from "@/lib/booth-requests-core";

// #10 Faza A2 — powiadomienia o zapotrzebowaniu na stoisko. Wysyłka przez sendAppEmail
// (nadawca z RESEND_FROM). Wywołujący łapie błąd — wysyłka nie blokuje zapisu.

const STATUS_TONE: Record<ItemStatus, EmailBadgeTone> = {
  pending: "warning",
  approved: "success",
  changed: "info",
  rejected: "danger",
};

const SMALL = `display: block; margin-top: 4px; font-size: 13px; line-height: 19px;`;

function itemLine(i: RequestItem, withDecision: boolean): string {
  const name = `<strong style="color: #111827;">${escapeHtml(i.label)}</strong>`;
  const qty = i.label === OTHER_NEEDS_LABEL && !i.catalog_item_id ? "" : ` — ${i.qty} ${escapeHtml(i.unit)}`;
  const note = i.note ? `<span style="${SMALL} color: #6b7280;">${escapeHtml(i.note)}</span>` : "";
  if (!withDecision) return `${name}${qty}${note}`;
  const status = effectiveStatus(i);
  const changed = status === "changed" ? ` (zatwierdzono: ${i.approved_qty ?? 0} ${escapeHtml(i.unit)})` : "";
  const decision = i.decision_note
    ? `<span style="${SMALL} color: #374151;"><em>Uwaga organizatora: ${escapeHtml(i.decision_note)}</em></span>`
    : "";
  return `${emailBadge(ITEM_STATUS[status].label, STATUS_TONE[status])}<br>${name}${qty}${changed}${note}${decision}`;
}

/** Do organizatora: partner wysłał (lub zmienił) wniosek — lista pozycji do akceptacji. */
export function buildBoothRequestSubmittedEmail(params: {
  partnerName: string;
  eventName: string;
  pendingItems: RequestItem[];
  lateChange: boolean;
  reviewUrl: string;
  logo?: EmailLogo | null;
}): { subject: string; html: string } {
  const partner = escapeHtml(params.partnerName);
  const event = escapeHtml(params.eventName);
  const url = escapeHtml(params.reviewUrl);
  const html = renderEmail({
    title: event,
    eyebrow: "Zapotrzebowanie na stoisko",
    logo: params.logo,
    heading: `Zapotrzebowanie na stoisko — ${partner}`,
    contentHtml: [
      emailText(`Partner <strong>${partner}</strong> wysłał do akceptacji zapotrzebowanie na stoisko (${event}).`),
      params.lateChange ? emailNotice("<strong>Zmiana zgłoszona po terminie składania wniosków.</strong>", "warning") : "",
      params.pendingItems.length
        ? `${emailSubheading("Pozycje do akceptacji")}${emailList(params.pendingItems.map((i) => itemLine(i, false)))}`
        : emailText("Zmieniono informacje o stoisku (obsługa, montaż, rozładunek) — bez nowych pozycji do akceptacji."),
      emailButton("Przejdź do wniosku", url),
      emailFallbackLink(url),
    ]
      .filter(Boolean)
      .join("\n      "),
  });
  return { subject: `Zapotrzebowanie na stoisko do akceptacji — ${params.partnerName}`, html };
}

export async function sendBoothRequestSubmittedEmail(
  params: Parameters<typeof buildBoothRequestSubmittedEmail>[0] & { to: string; eventLogoUrl?: string | null; eventId?: string | null },
) {
  const brand = await loadEmailLogo(params.eventLogoUrl, params.eventName);
  const { subject, html } = buildBoothRequestSubmittedEmail({ ...params, logo: brand?.logo });
  await sendAppEmail({ to: params.to, subject, html, eventId: params.eventId, attachments: logoAttachments(brand) });
}

/** Do partnera: organizator rozpatrzył wszystkie pozycje — decyzje z uwagami. */
export function buildBoothDecisionEmail(params: {
  partnerName: string;
  eventName: string;
  items: RequestItem[];
  panelUrl: string;
  logo?: EmailLogo | null;
}): { subject: string; html: string } {
  const partner = escapeHtml(params.partnerName);
  const event = escapeHtml(params.eventName);
  const url = escapeHtml(params.panelUrl);
  const html = renderEmail({
    title: event,
    eyebrow: "Zapotrzebowanie na stoisko",
    logo: params.logo,
    heading: "Decyzja w sprawie zapotrzebowania na stoisko",
    contentHtml: [
      emailText(`Organizator wydarzenia <strong>${event}</strong> rozpatrzył zapotrzebowanie firmy <strong>${partner}</strong>:`),
      emailList(params.items.map((i) => itemLine(i, true))),
      emailButton("Otwórz panel partnera", url),
      emailFallbackLink(url),
    ].join("\n      "),
  });
  return { subject: `Zapotrzebowanie na stoisko rozpatrzone — ${params.eventName}`, html };
}

export async function sendBoothDecisionEmail(
  params: Parameters<typeof buildBoothDecisionEmail>[0] & { to: string; eventLogoUrl?: string | null; eventId?: string | null },
) {
  const brand = await loadEmailLogo(params.eventLogoUrl, params.eventName);
  const { subject, html } = buildBoothDecisionEmail({ ...params, logo: brand?.logo });
  await sendAppEmail({ to: params.to, subject, html, eventId: params.eventId, attachments: logoAttachments(brand) });
}

/** Do partnera: organizator zmienił okna montażu/demontażu — wybrane godziny są poza nimi. */
export function buildBoothTimesNeedFixEmail(params: {
  partnerName: string;
  eventName: string;
  setupWindows: TimeWindow[];
  teardownWindows: TimeWindow[];
  panelUrl: string;
  logo?: EmailLogo | null;
}): { subject: string; html: string } {
  const partner = escapeHtml(params.partnerName);
  const event = escapeHtml(params.eventName);
  const url = escapeHtml(params.panelUrl);
  const list = (label: string, windows: TimeWindow[]) =>
    windows.length ? `${emailSubheading(label)}${emailList(windows.map((w) => escapeHtml(windowLabel(w))))}` : "";
  const html = renderEmail({
    title: event,
    eyebrow: "Zapotrzebowanie na stoisko",
    logo: params.logo,
    heading: "Popraw godziny montażu / demontażu",
    contentHtml: [
      emailText(
        `Organizator wydarzenia <strong>${event}</strong> zmienił godziny, w których można montować i demontować stoiska. Godziny wybrane we wniosku firmy <strong>${partner}</strong> są poza nowym zakresem — wybierz je ponownie w panelu partnera.`,
      ),
      list("Montaż", params.setupWindows),
      list("Demontaż", params.teardownWindows),
      emailButton("Otwórz panel partnera", url),
      emailFallbackLink(url),
    ]
      .filter(Boolean)
      .join("\n      "),
  });
  return { subject: `Popraw godziny montażu — ${params.eventName}`, html };
}

export async function sendBoothTimesNeedFixEmail(
  params: Parameters<typeof buildBoothTimesNeedFixEmail>[0] & { to: string; eventLogoUrl?: string | null; eventId?: string | null },
) {
  const brand = await loadEmailLogo(params.eventLogoUrl, params.eventName);
  const { subject, html } = buildBoothTimesNeedFixEmail({ ...params, logo: brand?.logo });
  await sendAppEmail({ to: params.to, subject, html, eventId: params.eventId, attachments: logoAttachments(brand) });
}
