"use server";

import { headers } from "next/headers";
import { revalidatePath } from "next/cache";
import { getPartnerContext } from "@/lib/partner-portal";
import { getOrigin } from "@/lib/request-origin";
import { parseGuestList } from "@/lib/guest-import-core";
import {
  addPartnerAttendee,
  getPartnerAttendee,
  getPartnerAttendees,
  partnerQuota,
  queuePartnerTicket,
  removePartnerAttendee,
} from "@/lib/partner-attendees";
import {
  PARTNER_ATTENDEE_BULK_MAX,
  PARTNER_ATTENDEE_MESSAGES as MSG,
  PARTNER_TICKET_RESEND_COOLDOWN_MIN,
  canResendTicket,
  parsePartnerAttendeeForm,
  remainingSlots,
} from "@/lib/partner-attendees-core";
import type { PartnerActionState } from "./actions";

// Bilety partnera: partner dodaje osoby (konto uczestnika + bilet QR do odhaczenia na wejściu).
// Autoryzacja przy KAŻDEJ akcji: getPartnerContext (zalogowany + aktywny dostęp do TEGO partnera +
// wydarzenie dostępne + partner_portal w planie). Zapisy przez service_role zawsze zawężone do
// partner_id i event_id z kontekstu — nigdy z formularza. Partner nie widzi ani nie zmienia osób
// innego partnera ani zwykłych uczestników.

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MAIL_LIMIT =
  "Osoba została dodana, ale biletu nie wysłano: na dziś wyczerpano limit maili z biletem. Wyślij bilet ponownie jutro.";
const MAIL_LIMIT_RESEND = "Na dziś wyczerpano limit maili z biletem (dla Twojej firmy albo tego adresu). Spróbuj jutro.";

function revalidate(partnerId: string, eventId: string) {
  revalidatePath(`/partner/${partnerId}`);
  revalidatePath(`/admin/events/${eventId}/partners/${partnerId}`);
  revalidatePath(`/admin/events/${eventId}/attendees`);
}

/** Kontekst partnera + limit; błąd jako stan formularza. */
async function attendeeContext(partnerId: string) {
  const ctx = await getPartnerContext(partnerId);
  if (!ctx) return { error: MSG.not_found } as const;
  const quota = partnerQuota(ctx.partner);
  if (quota === null) return { error: MSG.unavailable_feature } as const;
  return { ctx, quota } as const;
}

/** Dodanie jednej osoby (imię, nazwisko, e-mail) — od razu zatwierdzona, bilet mailem. */
export async function addPartnerAttendeeAction(
  partnerId: string,
  _prev: PartnerActionState,
  formData: FormData,
): Promise<PartnerActionState> {
  const c = await attendeeContext(partnerId);
  if ("error" in c) return { status: "error", message: c.error };
  if (c.quota === 0) return { status: "error", message: MSG.no_quota };

  const parsed = parsePartnerAttendeeForm((k) => formData.get(k));
  if (!parsed.ok) return { status: "error", message: parsed.error };

  // Pełny limit: odpowiedź bez pytania bazy o adres w wydarzeniu — ten sam komunikat dla każdego
  // nowego adresu (zapisanego inną drogą czy nie). Baza i tak pilnuje tej kolejności (add_partner_attendee).
  const current = await getPartnerAttendees(c.ctx.partner, c.ctx.event.id);
  if (!current.available) return { status: "error", message: MSG.unavailable_feature };
  if (remainingSlots(c.quota, current.attendees.length) === 0) {
    const mine = current.attendees.some((a) => a.email?.trim().toLowerCase() === parsed.value.email);
    return { status: "error", message: mine ? MSG.already_yours : MSG.quota };
  }

  const outcome = await addPartnerAttendee({
    partner: { id: c.ctx.partner.id, name: c.ctx.partner.name, quota: c.quota },
    event: c.ctx.event,
    person: parsed.value,
    origin: getOrigin(await headers()),
  });
  if (outcome.result === "added") {
    revalidate(partnerId, c.ctx.event.id);
    return { status: "success", message: outcome.mailQueued ? MSG.added : MAIL_LIMIT };
  }
  return { status: "error", message: MSG[outcome.result] };
}

/**
 * Wklejona lista (z Excela / CSV, jak import gości). Lista dłuższa niż wolne miejsca albo
 * PARTNER_ATTENDEE_BULK_MAX jest odrzucana w całości, zanim cokolwiek się zapisze. Każda osoba
 * idzie osobnym atomowym zapisem; limit pilnuje baza, więc równoległe dodanie nic nie przekroczy.
 */
export async function addPartnerAttendeeListAction(
  partnerId: string,
  _prev: PartnerActionState,
  formData: FormData,
): Promise<PartnerActionState> {
  const c = await attendeeContext(partnerId);
  if ("error" in c) return { status: "error", message: c.error };
  if (c.quota === 0) return { status: "error", message: MSG.no_quota };

  const text = formData.get("list");
  const { guests, errors } = parseGuestList(typeof text === "string" ? text.slice(0, 200_000) : "");
  if (guests.length === 0) {
    return {
      status: "error",
      message: errors.length
        ? `Nie rozpoznano żadnej osoby. Wiersz ${errors[0].line}: ${errors[0].reason}.`
        : "Wklej listę: imię, nazwisko i e-mail w każdym wierszu.",
    };
  }
  if (guests.length > PARTNER_ATTENDEE_BULK_MAX) {
    return { status: "error", message: `Jednorazowo możesz dodać najwyżej ${PARTNER_ATTENDEE_BULK_MAX} osób.` };
  }
  const current = await getPartnerAttendees(c.ctx.partner, c.ctx.event.id);
  if (!current.available) return { status: "error", message: MSG.unavailable_feature };
  // Osoby już na liście partnera nie zajmują nowych miejsc.
  const mine = new Set(current.attendees.map((a) => a.email?.trim().toLowerCase()));
  const fresh = guests.filter((g) => !mine.has(g.email));
  const free = remainingSlots(c.quota, current.attendees.length);
  if (fresh.length > free) {
    return {
      status: "error",
      message: `Na liście jest ${fresh.length} nowych osób, a zostało Ci ${free} wolnych miejsc. Skróć listę albo poproś organizatora o więcej miejsc.`,
    };
  }

  const origin = getOrigin(await headers());
  let added = 0;
  let already = guests.length - fresh.length;
  let unavailable = 0;
  let mailLimited = 0;
  let stop: string | null = null;
  for (const g of fresh) {
    const outcome = await addPartnerAttendee({
      partner: { id: c.ctx.partner.id, name: c.ctx.partner.name, quota: c.quota },
      event: c.ctx.event,
      person: { firstName: g.firstName, lastName: g.lastName, email: g.email },
      origin,
    });
    if (outcome.result === "added") {
      added++;
      if (!outcome.mailQueued) mailLimited++;
    } else if (outcome.result === "already_yours") already++;
    else if (outcome.result === "unavailable") unavailable++;
    else {
      stop = MSG[outcome.result];
      break;
    }
  }
  if (added > 0) revalidate(partnerId, c.ctx.event.id);

  const parts = [`Dodano: ${added}.`];
  if (already) parts.push(`Już na Twojej liście: ${already}.`);
  if (unavailable) parts.push(`Nie można dodać: ${unavailable} (jeśli te osoby są już zapisane na wydarzenie, mają swoje bilety).`);
  if (errors.length) parts.push(`Pominięte wiersze z błędami: ${errors.length}.`);
  if (mailLimited) parts.push(`Bez wysłanego biletu (dzienny limit maili): ${mailLimited}.`);
  if (stop) parts.push(stop);
  return { status: added > 0 ? "success" : "error", message: parts.join(" ") };
}

/**
 * Usunięcie osoby z listy partnera — tylko niezameldowanej; bilet przestaje działać, miejsce wraca.
 * Wiersz zostaje jako odrzucony (dane osoby usuwa organizator) — patrz removePartnerAttendee.
 */
export async function removePartnerAttendeeAction(partnerId: string, attendeeId: string): Promise<PartnerActionState> {
  const ctx = await getPartnerContext(partnerId);
  if (!ctx) return { status: "error", message: MSG.not_found };
  if (!UUID.test(attendeeId)) return { status: "error", message: "Nie znaleziono osoby na Twojej liście." };

  const result = await removePartnerAttendee(partnerId, ctx.event.id, attendeeId);
  if (result === "removed") {
    revalidate(partnerId, ctx.event.id);
    return { status: "success", message: "Usunięto. Miejsce wróciło do puli." };
  }
  if (result === "checked_in") {
    return { status: "error", message: "Ta osoba jest już zameldowana na wydarzeniu — nie można jej usunąć." };
  }
  if (result === "not_found") return { status: "error", message: "Nie znaleziono osoby na Twojej liście." };
  return { status: "error", message: "Nie udało się usunąć. Spróbuj ponownie." };
}

/** Ponowna wysyłka biletu: najwyżej raz na PARTNER_TICKET_RESEND_COOLDOWN_MIN min + dzienne limity maili. */
export async function resendPartnerTicketAction(partnerId: string, attendeeId: string): Promise<PartnerActionState> {
  const ctx = await getPartnerContext(partnerId);
  if (!ctx) return { status: "error", message: MSG.not_found };
  const quota = partnerQuota(ctx.partner) ?? 0;
  if (!UUID.test(attendeeId)) return { status: "error", message: "Nie znaleziono osoby na Twojej liście." };

  const person = await getPartnerAttendee(partnerId, ctx.event.id, attendeeId);
  if (!person || person.status !== "approved" || !person.email) {
    return { status: "error", message: "Nie znaleziono osoby na Twojej liście." };
  }
  if (!canResendTicket(person.ticket_sent_at, Date.now())) {
    return {
      status: "error",
      message: `Bilet został wysłany przed chwilą. Ponownie możesz wysłać za ${PARTNER_TICKET_RESEND_COOLDOWN_MIN} min.`,
    };
  }
  const queued = await queuePartnerTicket({
    partnerId: ctx.partner.id,
    partnerName: ctx.partner.name,
    partnerQuota: quota,
    eventId: ctx.event.id,
    organizationId: ctx.event.organization_id,
    attendeeId,
    to: person.email,
    firstName: person.first_name ?? "",
    origin: getOrigin(await headers()),
  });
  if (!queued) return { status: "error", message: MAIL_LIMIT_RESEND };
  return { status: "success", message: "Bilet zostanie wysłany ponownie za chwilę." };
}
