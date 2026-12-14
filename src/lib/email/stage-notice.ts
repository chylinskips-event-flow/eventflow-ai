import type { PremiereKind } from "@/lib/event-stages";
import {
  emailButton,
  emailFallbackLink,
  emailNotice,
  emailSmallPrint,
  emailText,
  emailTheme,
  escapeHtml,
  renderEmail,
  type EmailLogo,
} from "@/lib/email/layout";

/** Najdłuższy dopisek organizatora w mailu premiery. */
export const STAGE_NOTICE_NOTE_MAX = 600;

const COPY: Record<PremiereKind, { eyebrow: string; subject: (event: string) => string; lead: (event: string) => string; button: string }> = {
  program: {
    eyebrow: "Program jest już dostępny",
    subject: (event) => `Program wydarzenia ${event} jest już dostępny`,
    lead: (event) =>
      `Agenda i prelegenci wydarzenia <strong>${event}</strong> są już w Twoim panelu uczestnika. Zapisz sesje, które Cię interesują, do Mojej agendy, a w dniu wydarzenia zobaczysz, co trwa teraz, i zadasz pytania prelegentom.`,
    button: "Zobacz program",
  },
  partners: {
    eyebrow: "Poznaj partnerów",
    subject: (event) => `Poznaj partnerów wydarzenia ${event}`,
    lead: (event) =>
      `Partnerzy wydarzenia <strong>${event}</strong> są już w Twoim panelu uczestnika: ich wizytówki, stoiska i materiały do pobrania.`,
    button: "Zobacz partnerów",
  },
};

/** Treść maila premiery etapu (czysta funkcja, testowalna). Dopisek organizatora jest escapowany. */
export function buildStageNoticeEmail(params: {
  kind: PremiereKind;
  firstName: string | null;
  eventName: string;
  /** Osobisty link do panelu uczestnika (/a/{token}). */
  accessUrl: string;
  note?: string | null;
  accentColor?: string | null;
  logo?: EmailLogo | null;
}): { subject: string; html: string } {
  const copy = COPY[params.kind];
  const event = escapeHtml(params.eventName);
  const theme = emailTheme(params.accentColor);
  const name = params.firstName?.trim();
  const note = params.note?.trim().slice(0, STAGE_NOTICE_NOTE_MAX);
  const url = escapeHtml(params.accessUrl);

  const html = renderEmail({
    title: event,
    eyebrow: copy.eyebrow,
    heading: name ? `Cześć, ${escapeHtml(name)}!` : "Cześć!",
    theme,
    logo: params.logo,
    preheader: escapeHtml(copy.subject(params.eventName)),
    contentHtml: [
      emailText(copy.lead(event)),
      ...(note ? [emailNotice(escapeHtml(note).replace(/\n/g, "<br>"))] : []),
      emailButton(copy.button, url, theme),
      emailFallbackLink(url, theme),
      emailSmallPrint(
        "Dostajesz tę wiadomość, bo jesteś zarejestrowany na to wydarzenie. Link prowadzi do Twojego osobistego panelu, nie przekazuj go innym osobom.",
      ),
    ].join("\n      "),
  });
  return { subject: copy.subject(params.eventName), html };
}
