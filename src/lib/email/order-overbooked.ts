import { sendAppEmail } from "@/lib/email/send";
import { emailDetails, emailNotice, emailText, escapeHtml, renderEmail, type EmailLogo } from "@/lib/email/layout";
import { loadEmailLogo, logoAttachments } from "@/lib/email/logo";
import { formatPrice } from "@/lib/tickets";

// Do organizatora: płatność potwierdzona po wygaśnięciu rezerwacji, a pula była już wyczerpana,
// albo przy osiągniętym limicie uczestników z planu, albo gdy adres kupującego ma już aktywną
// rejestrację na wydarzenie (np. równoległy zapis bezpłatny).
// Bilet nie został wystawiony — organizator decyduje o zwrocie (brak automatycznego zwrotu).

export type OverbookedOrderInfo = {
  eventName: string;
  buyerName: string;
  buyerEmail: string;
  amount: number; // grosze
  currency: string;
  sessionId: string;
  p24OrderId: string;
  /**
   * Przyczyna: wyczerpana pula biletów (domyślnie), limit uczestników z planu albo aktywna
   * rejestracja tego adresu na wydarzenie.
   */
  reason?: "pool" | "attendee_limit" | "duplicate";
  /** Logo wydarzenia (publiczny adres pliku). */
  eventLogoUrl?: string | null;
};

export function buildOrderOverbookedEmail(info: OverbookedOrderInfo, logo: EmailLogo | null = null): { subject: string; html: string } {
  const e = (v: string) => escapeHtml(v);
  const cause =
    info.reason === "attendee_limit"
      ? "wydarzenie osiągnęło limit uczestników dostępny w Twoim planie"
      : info.reason === "duplicate"
        ? "ten adres e-mail ma już aktywną rejestrację na to wydarzenie (np. zapisał się równolegle bezpłatnie)"
        : "rezerwacja kupującego wygasła, a pula biletów została w tym czasie wyczerpana";
  const action =
    info.reason === "attendee_limit"
      ? "zmień plan na wyższy i dodaj uczestnika ręcznie albo zwróć płatność w panelu Przelewy24"
      : info.reason === "duplicate"
        ? "zwróć płatność w panelu Przelewy24 albo przypisz bilet ręcznie"
        : "zwiększ pulę i wystaw bilet ręcznie albo zwróć płatność w panelu Przelewy24";
  const heading =
    info.reason === "duplicate" ? "Płatność od osoby już zarejestrowanej" : "Płatność bez wolnego miejsca";
  const html = renderEmail({
    title: e(info.eventName),
    eyebrow: "Płatności",
    logo,
    heading,
    contentHtml: [
      emailText(`Przelewy24 potwierdziły płatność za bilet, ale ${cause}.`),
      emailNotice("<strong>Bilet nie został wystawiony.</strong>", "warning"),
      emailDetails([
        ["Kupujący", `${e(info.buyerName)}<br><span style="color: #6b7280;">${e(info.buyerEmail)}</span>`],
        ["Kwota", `<strong>${e(formatPrice(info.amount, info.currency))}</strong>`],
        ["Numer transakcji Przelewy24", e(info.p24OrderId)],
        ["Identyfikator sesji", e(info.sessionId)],
      ]),
      emailText(`<strong>Co zrobić:</strong> ${action} i poinformuj kupującego.`, { margin: "0" }),
    ].join("\n      "),
  });
  return { subject: `${heading}: ${info.eventName}`, html };
}

export async function sendOrderOverbookedEmail(to: string, info: OverbookedOrderInfo, eventId?: string | null) {
  const brand = await loadEmailLogo(info.eventLogoUrl, info.eventName);
  const { subject, html } = buildOrderOverbookedEmail(info, brand?.logo);
  await sendAppEmail({ to, subject, html, eventId, attachments: logoAttachments(brand) });
}
