import { createAdminClient } from "@/lib/supabase/admin";
import {
  DEFAULT_EMAIL_THEME,
  emailButton,
  emailFallbackLink,
  emailParagraphs,
  emailQrBlock,
  renderEmail,
  type EmailLogo,
  type EmailTheme,
} from "@/lib/email/layout";

export type MessageTemplateType =
  | "registration_confirmed"
  | "registration_pending"
  | "registration_approved"
  | "registration_rejected"
  | "welcome_approved"
  | "welcome_pending";

export type MessageTemplate = {
  subject: string | null;
  body: string;
  body_mode: "structured" | "html";
  body_heading: string | null;
  body_main: string | null;
  body_footer: string | null;
};

type DefaultTemplate = {
  subject: string | null;
  body_heading: string | null;
  body_main: string | null;
  body_footer: string | null;
};

export const DEFAULT_TEMPLATES: Record<MessageTemplateType, DefaultTemplate> = {
  registration_confirmed: {
    subject: "Potwierdzenie rejestracji – {nazwa_eventu}",
    body_heading: "Witaj, {imię}!",
    body_main: "Twoja rejestracja na {nazwa_eventu} została potwierdzona.",
    body_footer: "Pokaż ten kod przy wejściu na wydarzenie.",
  },

  registration_pending: {
    subject: "Zgłoszenie oczekuje na zatwierdzenie – {nazwa_eventu}",
    body_heading: "Witaj, {imię}!",
    body_main:
      "Otrzymaliśmy Twoje zgłoszenie na {nazwa_eventu}.\n\n" +
      "Organizator musi jeszcze zatwierdzić Twoją rejestrację. " +
      "Gdy to się stanie, otrzymasz kolejny email z dostępem i kodem QR.",
    body_footer: null,
  },

  registration_approved: {
    subject: "Potwierdzenie rejestracji – {nazwa_eventu}",
    body_heading: "Witaj, {imię}!",
    body_main: "Twoja rejestracja na {nazwa_eventu} została potwierdzona.",
    body_footer: "Pokaż ten kod przy wejściu na wydarzenie.",
  },

  registration_rejected: {
    subject: "Rejestracja nie została zatwierdzona – {nazwa_eventu}",
    body_heading: "Witaj, {imię}.",
    body_main:
      "Niestety Twoja rejestracja na {nazwa_eventu} " +
      "nie została zatwierdzona przez organizatora.",
    body_footer: null,
  },

  welcome_approved: {
    subject: null,
    body_heading: null,
    body_main: "{imię}, cieszymy się, że będziesz z nami na {nazwa_eventu}.",
    body_footer: null,
  },

  welcome_pending: {
    subject: null,
    body_heading: null,
    body_main:
      "Dziękujemy za zgłoszenie! Twoja rejestracja na {nazwa_eventu} " +
      "oczekuje na zatwierdzenie przez organizatora. " +
      "Otrzymasz email, gdy zostanie zaakceptowana.",
    body_footer: null,
  },
};

const HAS_QR = new Set<MessageTemplateType>([
  "registration_confirmed",
  "registration_approved",
]);

/** Napis nad nazwą wydarzenia w pasku maila — rodzaj wiadomości. */
const EYEBROW: Partial<Record<MessageTemplateType, string>> = {
  registration_confirmed: "Potwierdzenie rejestracji",
  registration_approved: "Potwierdzenie rejestracji",
  registration_pending: "Zgłoszenie przyjęte",
  registration_rejected: "Rejestracja",
};

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

export function buildStructuredHtml(
  type: MessageTemplateType,
  heading: string | null,
  main: string | null,
  footer: string | null,
  theme: EmailTheme = DEFAULT_EMAIL_THEME,
  logo: EmailLogo | null = null,
): string {
  if (type.startsWith("welcome_")) {
    return main ?? "";
  }

  // Wspólny układ maili uczestnika. {nazwa_eventu} i {link_dostępu} podstawia applyVariables
  // (z escapowaniem) przy wysyłce; QR to obraz inline (cid:qr-code) z załącznika maila.
  const headingHtml = heading ? escapeHtml(heading) : null;
  const mainHtml = emailParagraphs(main);

  const frame = { title: "{nazwa_eventu}", eyebrow: EYEBROW[type] ?? null, heading: headingHtml, theme, logo };

  if (HAS_QR.has(type)) {
    return renderEmail({
      ...frame,
      contentHtml: [
        mainHtml,
        emailQrBlock(footer ? escapeHtml(footer) : null),
        emailButton("Otwórz mój panel", "{link_dostępu}", theme),
        emailFallbackLink("{link_dostępu}", theme),
      ].join("\n      "),
    });
  }

  return renderEmail({ ...frame, contentHtml: mainHtml });
}

/**
 * Treść szablonu jako zwykły tekst (do wyświetlenia w aplikacji, nie w mailu): znaczniki
 * usunięte, <br> i akapity jako nowe linie, encje z applyVariables zamienione z powrotem.
 * React escapuje wynik, więc HTML organizatora nie wykona się na stronie platformy.
 */
export function templateToPlainText(html: string): string {
  return html
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(p|div|h[1-6]|li)>/gi, "\n")
    .replace(/<[^>]*>/g, "")
    .replace(/&quot;/g, '"')
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

export function applyVariables(
  template: string,
  vars: Record<string, string>,
): string {
  return Object.entries(vars).reduce((result, [key, raw]) => {
    const safe = escapeHtml(raw);
    return result.replace(new RegExp(`\\{${key}\\}`, "g"), () => safe);
  }, template);
}

/**
 * Temat maila to zwykły tekst (nagłówek), nie HTML: wartości podstawiane bez escapowania,
 * inaczej „Rock & Roll” trafia do skrzynki jako „Rock &amp; Roll”. Znaki nowej linii
 * zamieniane na spacje — temat jest jednolinijkowy.
 */
export function applySubjectVariables(
  template: string,
  vars: Record<string, string>,
): string {
  return Object.entries(vars)
    .reduce(
      (result, [key, raw]) => result.replace(new RegExp(`\\{${key}\\}`, "g"), () => raw),
      template,
    )
    .replace(/[\r\n]+/g, " ")
    .trim();
}

export async function getTemplate(
  eventId: string,
  type: MessageTemplateType,
  /** Motyw maila (kolor wydarzenia) dla treści w trybie strukturalnym. */
  theme?: EmailTheme,
  /** Logo wydarzenia w nagłówku (treść strukturalna). */
  logo?: EmailLogo | null,
): Promise<MessageTemplate> {
  const supabase = createAdminClient();
  const { data } = await supabase
    .from("event_message_templates")
    .select("subject, body, body_mode, body_heading, body_main, body_footer")
    .eq("event_id", eventId)
    .eq("template_type", type)
    .maybeSingle();

  if (data) {
    const body =
      (data.body_mode as string) === "structured"
        ? buildStructuredHtml(
            type,
            data.body_heading as string | null,
            data.body_main as string | null,
            data.body_footer as string | null,
            theme,
            logo,
          )
        : (data.body as string);
    return {
      subject: data.subject as string | null,
      body,
      body_mode: data.body_mode as "structured" | "html",
      body_heading: data.body_heading as string | null,
      body_main: data.body_main as string | null,
      body_footer: data.body_footer as string | null,
    };
  }

  const def = DEFAULT_TEMPLATES[type];
  return {
    subject: def.subject,
    body: buildStructuredHtml(type, def.body_heading, def.body_main, def.body_footer, theme, logo),
    body_mode: "structured",
    body_heading: def.body_heading,
    body_main: def.body_main,
    body_footer: def.body_footer,
  };
}
