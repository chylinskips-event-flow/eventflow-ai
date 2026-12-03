import { colord } from "colord";
import { BRAND_NAME } from "@/lib/brand";
import { EMAIL_PLATFORM_FOOTER_END, EMAIL_PLATFORM_FOOTER_START } from "@/lib/platform-branding-core";
import { normalizeEventColorInput, suggestReadableColor } from "@/lib/event-theme";

// Wspólny układ wszystkich maili aplikacji (uczestnik, partner, organizator): szare tło,
// biała karta z paskiem w kolorze akcentu, jednolita stopka. Wyłącznie tabele i style
// inline — bez flexboxa i zewnętrznych arkuszy (Gmail, Outlook, aplikacje mobilne).
// Maile uczestnika biorą akcent z koloru wydarzenia, pozostałe mają indigo Eventro.

export const QR_CONTENT_ID = "qr-code";
export const EMAIL_INDIGO = "#4f46e5";

const FONT = "font-family: Arial, Helvetica, sans-serif;";
const TEXT = "#374151";
const MUTED = "#6b7280";
const BORDER = "#e5e7eb";

export type EmailTheme = {
  /** Tło paska nagłówka i przycisków. */
  accent: string;
  /** Tekst na akcencie (biały albo prawie czarny — co czytelniejsze). */
  onAccent: string;
  /** Kolor linków na białym tle (akcent przyciemniony do kontrastu 4,5:1). */
  link: string;
};

/** Pole na logo w nagłówku (px); obraz renderujemy w 2× dla ekranów o dużej gęstości. */
export const LOGO_BOX = { width: 180, height: 44 } as const;

/** Logo wydarzenia w nagłówku. `src` to cid: załącznika (mail) albo adres pliku (podgląd w panelu). */
export type EmailLogo = {
  src: string;
  width?: number;
  height: number;
  /** Zwykły tekst — escapowany przy renderowaniu. */
  alt: string;
  /** Jasne logo na przezroczystym tle — nie kładziemy go na białej plakietce. */
  light?: boolean;
};

export const DEFAULT_EMAIL_THEME: EmailTheme = { accent: EMAIL_INDIGO, onAccent: "#ffffff", link: EMAIL_INDIGO };

/** Motyw maila z koloru wydarzenia; brak koloru, kolor domyślny albo niepoprawny = indigo Eventro. */
export function emailTheme(primaryColor?: string | null): EmailTheme {
  const hex = normalizeEventColorInput(primaryColor);
  if (!hex) return DEFAULT_EMAIL_THEME;
  const onAccent = colord(hex).contrast("#ffffff") >= colord(hex).contrast("#111827") ? "#ffffff" : "#111827";
  return { accent: hex, onAccent, link: suggestReadableColor(hex) ?? hex };
}

export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/** Akapit treści. `html` musi być już bezpieczny. */
export function emailText(html: string, opts: { muted?: boolean; small?: boolean; margin?: string } = {}): string {
  const size = opts.small ? "13px; line-height: 20px" : "15px; line-height: 23px";
  return `<p style="${FONT} margin: ${opts.margin ?? "0 0 14px"}; font-size: ${size}; color: ${opts.muted ? MUTED : TEXT};">${html}</p>`;
}

/** Akapity z tekstu (podwójny enter = nowy akapit). Tekst jest escapowany. */
export function emailParagraphs(text: string | null): string {
  return (text ?? "")
    .split("\n\n")
    .filter((p) => p.trim())
    .map((p) => emailText(escapeHtml(p).replace(/\n/g, "<br>")))
    .join("\n      ");
}

/** Przycisk w tabeli (działa też w Outlooku). `url` musi być już bezpieczny dla HTML. */
export function emailButton(label: string, url: string, theme: EmailTheme = DEFAULT_EMAIL_THEME): string {
  return `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin: 28px auto 20px;">
        <tr>
          <td align="center" bgcolor="${theme.accent}" style="border-radius: 10px; background: ${theme.accent};">
            <a href="${url}" style="${FONT} display: inline-block; padding: 14px 32px; font-size: 16px; line-height: 20px; font-weight: bold; color: ${theme.onAccent}; text-decoration: none; border-radius: 10px;">${escapeHtml(label)}</a>
          </td>
        </tr>
      </table>`;
}

/** Link awaryjny pod przyciskiem. `url` musi być już bezpieczny dla HTML. */
export function emailFallbackLink(url: string, theme: EmailTheme = DEFAULT_EMAIL_THEME): string {
  return `<p style="${FONT} margin: 0 0 4px; font-size: 12px; line-height: 18px; color: ${MUTED}; text-align: center;">Jeśli przycisk nie działa, skopiuj ten link do przeglądarki:</p>
      <p style="${FONT} margin: 0; font-size: 12px; line-height: 18px; text-align: center; word-break: break-all;"><a href="${url}" style="color: ${theme.link};">${url}</a></p>`;
}

/** Kod QR osadzony jako obraz inline (Content-ID = załącznik maila) na jasnym panelu. */
export function emailQrBlock(instruction: string | null): string {
  const caption = instruction
    ? `\n                <p style="${FONT} margin: 14px 0 0; font-size: 14px; line-height: 20px; font-weight: bold; color: #111827; text-align: center;">${instruction}</p>`
    : "";
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin: 24px 0 0;">
        <tr>
          <td align="center" bgcolor="#f9fafb" style="padding: 24px 16px; background: #f9fafb; border: 1px solid ${BORDER}; border-radius: 14px;">
            <table role="presentation" cellpadding="0" cellspacing="0" border="0">
              <tr>
                <td align="center" bgcolor="#ffffff" style="padding: 12px; background: #ffffff; border: 1px solid ${BORDER}; border-radius: 12px;">
                  <img src="cid:${QR_CONTENT_ID}" alt="Kod QR do wejścia" width="200" height="200" style="display: block; width: 200px; height: 200px; border: 0;" />
                </td>
              </tr>
            </table>${caption}
          </td>
        </tr>
      </table>`;
}

/** Tabela „etykieta — wartość” (dane zamówienia itp.). Wartości muszą być już bezpieczne. */
export function emailDetails(rows: [label: string, valueHtml: string][]): string {
  const body = rows
    .map(
      ([label, value], i) => `<tr>
          <td valign="top" style="${FONT} padding: 10px 12px 10px 0; ${i ? `border-top: 1px solid ${BORDER};` : ""} width: 38%; font-size: 13px; line-height: 20px; color: ${MUTED};">${escapeHtml(label)}</td>
          <td valign="top" style="${FONT} padding: 10px 0; ${i ? `border-top: 1px solid ${BORDER};` : ""} font-size: 14px; line-height: 20px; color: #111827; word-break: break-word;">${value}</td>
        </tr>`,
    )
    .join("\n        ");
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin: 4px 0 18px; border-top: 1px solid ${BORDER}; border-bottom: 1px solid ${BORDER};">
        ${body}
      </table>`;
}

const NOTICE = {
  warning: { bg: "#fffbeb", border: "#f59e0b", text: "#78350f" },
  info: { bg: "#eef2ff", border: EMAIL_INDIGO, text: "#312e81" },
} as const;

/** Wyróżniona ramka z ważną informacją. `html` musi być już bezpieczny. */
export function emailNotice(html: string, tone: keyof typeof NOTICE = "info"): string {
  const c = NOTICE[tone];
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin: 0 0 18px;">
        <tr>
          <td bgcolor="${c.bg}" style="${FONT} padding: 12px 16px; background: ${c.bg}; border-left: 4px solid ${c.border}; border-radius: 8px; font-size: 14px; line-height: 21px; color: ${c.text};">${html}</td>
        </tr>
      </table>`;
}

const BADGE = {
  neutral: { bg: "#f3f4f6", text: "#374151" },
  success: { bg: "#dcfce7", text: "#166534" },
  warning: { bg: "#fef3c7", text: "#92400e" },
  danger: { bg: "#fee2e2", text: "#991b1b" },
  info: { bg: "#e0e7ff", text: "#3730a3" },
} as const;
export type EmailBadgeTone = keyof typeof BADGE;

/** Etykieta stanu („Zatwierdzone”, „Odrzucone”). */
export function emailBadge(label: string, tone: EmailBadgeTone = "neutral"): string {
  const c = BADGE[tone];
  return `<span style="${FONT} display: inline-block; padding: 2px 10px; border-radius: 999px; background: ${c.bg}; color: ${c.text}; font-size: 12px; line-height: 18px; font-weight: bold;">${escapeHtml(label)}</span>`;
}

/** Lista pozycji w ramce, każda w osobnym wierszu tabeli. Pozycje muszą być już bezpieczne. */
export function emailList(items: string[]): string {
  const rows = items
    .map(
      (html, i) => `<tr>
          <td style="${FONT} padding: 14px 16px; ${i ? `border-top: 1px solid ${BORDER};` : ""} font-size: 14px; line-height: 21px; color: ${TEXT};">${html}</td>
        </tr>`,
    )
    .join("\n        ");
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin: 4px 0 18px; border: 1px solid ${BORDER}; border-radius: 12px;">
        ${rows}
      </table>`;
}

/** Śródtytuł sekcji („Pozycje do akceptacji”). */
export function emailSubheading(text: string): string {
  return `<p style="${FONT} margin: 20px 0 8px; font-size: 12px; line-height: 16px; font-weight: bold; letter-spacing: 0.08em; text-transform: uppercase; color: ${MUTED};">${escapeHtml(text)}</p>`;
}

/** Drobny dopisek oddzielony linią (bezpieczeństwo linku, ważność zaproszenia). */
export function emailSmallPrint(html: string): string {
  return `<p style="${FONT} margin: 28px 0 0; padding-top: 16px; border-top: 1px solid ${BORDER}; font-size: 13px; line-height: 20px; color: ${MUTED};">${html}</p>`;
}

/**
 * Logo nad nazwą wydarzenia, na białej plakietce (czytelne na każdym kolorze paska).
 * Jasne, przezroczyste logo idzie bez plakietki na ciemny pasek, a na jasnym pasku
 * na ciemną plakietkę.
 */
function emailLogoBlock(logo: EmailLogo, theme: EmailTheme): string {
  const tile = !logo.light ? "#ffffff" : theme.onAccent === "#ffffff" ? null : "#111827";
  const size = `${logo.width ? `width="${logo.width}" ` : ""}height="${logo.height}"`;
  const css = `display: block; ${logo.width ? `width: ${logo.width}px; ` : ""}height: ${logo.height}px; border: 0; ${FONT} font-size: 14px; font-weight: bold; color: ${tile === "#ffffff" ? "#111827" : "#ffffff"};`;
  const img = `<img src="${escapeHtml(logo.src)}" alt="${escapeHtml(logo.alt)}" ${size} style="${css}" />`;
  const cell = tile
    ? `<td bgcolor="${tile}" style="padding: 8px 12px; background: ${tile}; border-radius: 10px;">${img}</td>`
    : `<td style="padding: 0;">${img}</td>`;
  return `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin: 0 0 16px;">
              <tr>${cell}</tr>
            </table>
            `;
}

/**
 * Szkielet maila. `title`, `eyebrow`, `heading` i `contentHtml` muszą być już bezpieczne dla HTML
 * (escapowane albo zmienne szablonu typu {nazwa_eventu}, podstawiane później z escapowaniem).
 */
export function renderEmail(params: {
  /** Duży tekst w pasku nagłówka — zwykle nazwa wydarzenia. */
  title: string;
  /** Mały napis nad tytułem: rodzaj wiadomości („Potwierdzenie rejestracji”). */
  eyebrow?: string | null;
  heading: string | null;
  contentHtml: string;
  theme?: EmailTheme;
  /** Tekst podglądu w skrzynce (ukryty w treści). */
  preheader?: string | null;
  logo?: EmailLogo | null;
}): string {
  const theme = params.theme ?? DEFAULT_EMAIL_THEME;
  const eyebrow = params.eyebrow
    ? `<p style="${FONT} margin: 0 0 6px; font-size: 12px; line-height: 16px; font-weight: bold; letter-spacing: 0.1em; text-transform: uppercase; color: ${theme.onAccent}; opacity: 0.8;">${params.eyebrow}</p>
            `
    : "";
  const heading = params.heading
    ? `<h1 style="${FONT} margin: 0 0 16px; font-size: 24px; line-height: 30px; color: #111827;">${params.heading}</h1>\n      `
    : "";
  const logo = params.logo ? emailLogoBlock(params.logo, theme) : "";
  const preheader = params.preheader
    ? `<div style="display: none; max-height: 0; overflow: hidden; mso-hide: all;">${params.preheader}</div>\n`
    : "";
  return `<!doctype html>
<html lang="pl">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<meta name="color-scheme" content="light" />
<title>${params.title}</title>
</head>
<body style="margin: 0; padding: 0; background: #f3f4f6;">
${preheader}<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#f3f4f6" style="background: #f3f4f6;">
  <tr>
    <td align="center" style="padding: 32px 12px;">
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width: 580px; background: #ffffff; border: 1px solid ${BORDER}; border-radius: 16px; overflow: hidden;">
        <tr>
          <td bgcolor="${theme.accent}" style="background: ${theme.accent}; padding: 24px 32px;">
            ${logo}${eyebrow}<p style="${FONT} margin: 0; font-size: 20px; line-height: 26px; font-weight: bold; color: ${theme.onAccent};">${params.title}</p>
          </td>
        </tr>
        <tr>
          <td style="padding: 32px; ${FONT} font-size: 15px; line-height: 23px; color: ${TEXT};">
      ${heading}${params.contentHtml}
          </td>
        </tr>
      </table>
      ${EMAIL_PLATFORM_FOOTER_START}<p style="${FONT} margin: 20px 0 0; font-size: 12px; line-height: 18px; color: #9ca3af; text-align: center;">Wiadomość wysłana przez platformę wydarzeń</p>
      <p style="${FONT} margin: 2px 0 0; font-size: 12px; line-height: 18px; font-weight: bold; color: #6b7280; text-align: center;">${BRAND_NAME} · eventro.pl</p>${EMAIL_PLATFORM_FOOTER_END}
    </td>
  </tr>
</table>
</body>
</html>`;
}
