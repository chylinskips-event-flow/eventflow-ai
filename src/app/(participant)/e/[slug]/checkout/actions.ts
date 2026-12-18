"use server";

import {
  EMAIL_MAX,
  NAME_MAX,
  missingFieldMessage,
  missingRequiredFields,
  nonEmptyProfile,
  parseRequiredFields,
  profileFromForm,
  type AttendeeProfile,
} from "@/lib/attendee-fields";

import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { createAdminClient } from "@/lib/supabase/admin";
import { getOrigin } from "@/lib/request-origin";
import { buildEventApexUrl, buildEventInternalPath } from "@/lib/event-url";
import { queueAttendeeEmail } from "@/lib/email/outbox";
import {
  setAttendeeSessionCookie,
} from "@/lib/attendee-session";
import { getRegistrationUnavailableReason, type Event } from "@/lib/events";
import { getPaymentConfig, registerTransaction, getP24BaseUrl } from "@/lib/p24";
import { randomUUID } from "crypto";
import { ATTENDEE_LIMIT_MESSAGE, hasFeature, isAttendeeLimitReached } from "@/lib/entitlements";
import {
  DUPLICATE_REGISTRATION_ERROR_MESSAGE,
  handleDuplicateRegistration,
  isActiveEmailConflict,
} from "@/lib/duplicate-registration";
import { CHECKOUT_SESSION_COOKIE, CHECKOUT_SESSION_MAX_AGE_SECONDS } from "@/lib/checkout-return";
import {
  PENDING_ORDER_TTL_MINUTES,
  computeDiscountAmount,
  hasDiscountUsesLeft,
  initialAttendeeStatus,
  isWithinWindow,
  totalAfterDiscount,
} from "@/lib/checkout-core";
import { isTransientDbError, throwIfDbError, TRANSIENT_MESSAGE } from "@/lib/db-errors";
import {
  checkRegistrationRateLimit,
  REGISTRATION_RATE_LIMITED_MESSAGE,
} from "@/lib/registration-rate-limit";
import { parseInvoiceForm } from "@/lib/invoice-request-core";

export type FreeCheckoutState = {
  status: "idle" | "error" | "already_registered";
  message?: string;
  /** Chwilowy problem z bazą — ponowienie za chwilę ma sens. */
  retryable?: boolean;
};

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const TRANSIENT_STATE = { status: "error", message: TRANSIENT_MESSAGE, retryable: true } as const;

/**
 * Stany zwrócone przez issueFreeTicket, gdy nie udało się usunąć zamówienia przy sprzątaniu:
 * zamówienie (opłacone na 0 zł, z kodem rabatowym) zostaje w bazie, więc miejsce w puli, uczestnik
 * i użycie kodu też zostają — inaczej licznik kodu i sprzedaży rozjechałby się z zamówieniami.
 * Wewnętrzny znacznik (WeakSet), nie pole stanu — nie trafia do przeglądarki.
 */
const orderCleanupFailedStates = new WeakSet<FreeCheckoutState>();

const RATE_LIMITED_STATE = { status: "error", message: REGISTRATION_RATE_LIMITED_MESSAGE, retryable: true } as const;

const TOO_LONG_MESSAGE = "Imię, nazwisko albo e-mail są za długie.";

/** Te same limity długości co w rejestracji — baza nie ma CHECK, a dane trafiają do attendees i orders. */
function fieldsTooLong(firstName: string, lastName: string, email: string): boolean {
  return firstName.trim().length > NAME_MAX || lastName.trim().length > NAME_MAX || email.trim().length > EMAIL_MAX;
}

/**
 * Chwilowa awaria bazy w trakcie odczytów (wydarzenie, typ biletu, kod rabatowy, limity) nie może
 * wylecieć do przeglądarki jako wyjątek ani udawać „Wydarzenie nie istnieje” — zamieniamy ją
 * na komunikat „spróbuj za chwilę”. redirect() i pozostałe błędy przepuszczamy bez zmian.
 */
async function withTransientDbErrors<S>(what: string, run: () => Promise<S>): Promise<S | typeof TRANSIENT_STATE> {
  try {
    return await run();
  } catch (error) {
    if (isTransientDbError(error)) {
      console.error(`[checkout] ${what}: db read failed:`, error.code || "unknown");
      return TRANSIENT_STATE;
    }
    throw error;
  }
}

export async function completeFreeCheckout(
  eventId: string,
  slug: string,
  ticketTypeId: string,
  prev: FreeCheckoutState,
  formData: FormData,
): Promise<FreeCheckoutState> {
  return withTransientDbErrors("free", () => completeFreeCheckoutUnsafe(eventId, slug, ticketTypeId, prev, formData));
}

async function completeFreeCheckoutUnsafe(
  eventId: string,
  slug: string,
  ticketTypeId: string,
  _prev: FreeCheckoutState,
  formData: FormData,
): Promise<FreeCheckoutState> {
  const firstName = formData.get("first_name");
  const lastName = formData.get("last_name");
  const email = formData.get("email");
  const gdprConsent = formData.get("gdpr_consent");
  const marketingConsent = formData.get("marketing_consent") === "on";

  if (typeof firstName !== "string" || !firstName.trim())
    return { status: "error", message: "Podaj imię." };
  if (typeof lastName !== "string" || !lastName.trim())
    return { status: "error", message: "Podaj nazwisko." };
  if (typeof email !== "string" || !EMAIL_PATTERN.test(email.trim()))
    return { status: "error", message: "Podaj poprawny adres email." };
  if (fieldsTooLong(firstName, lastName, email))
    return { status: "error", message: TOO_LONG_MESSAGE };
  if (!gdprConsent)
    return { status: "error", message: "Zgoda na przetwarzanie danych jest wymagana." };

  const supabase = createAdminClient();

  // 1. Verify event + ticket type (server-side, amounts never from client)
  const { data: event, error: eventError } = await supabase
    .from("events")
    .select("*")
    .eq("id", eventId)
    .is("deleted_at", null)
    .maybeSingle<Event>();
  throwIfDbError("checkout event", eventError);

  if (!event)
    return { status: "error", message: "Wydarzenie nie istnieje." };
  const freeUnavailable = getRegistrationUnavailableReason(event);
  if (freeUnavailable) return { status: "error", message: freeUnavailable };
  const profile = profileFromForm(formData);
  const missingFree = missingFieldMessage(missingRequiredFields(parseRequiredFields(event.required_attendee_fields), profile));
  if (missingFree) return { status: "error", message: missingFree };

  // Limit prób (e-mail i IP) przed duplikatem, rezerwacją puli, zapisami i mailem.
  if (!(await checkRegistrationRateLimit({ eventId: event.id, email: email.trim(), headers: await headers() })))
    return RATE_LIMITED_STATE;

  // Bilet darmowy = rejestracja bez płatności: ten sam adres już zarejestrowany w tym
  // wydarzeniu → bez nowego rekordu i bez rezerwacji puli, link do panelu (jak „Wejdź ponownie”).
  const duplicateMessage = await handleDuplicateRegistration({
    eventId: event.id,
    slug: event.slug,
    email: email.trim(),
    headers: await headers(),
  });
  if (duplicateMessage) return { status: "already_registered", message: duplicateMessage };

  if (await isAttendeeLimitReached(event, { includePendingOrders: true }))
    return { status: "error", message: ATTENDEE_LIMIT_MESSAGE };

  const { data: tt, error: ttError } = await supabase
    .from("ticket_types")
    .select("*")
    .eq("id", ticketTypeId)
    .eq("event_id", eventId)
    .eq("enabled", true)
    .maybeSingle();
  throwIfDbError("checkout ticket type", ttError);

  if (!tt)
    return { status: "error", message: "Typ biletu niedostępny." };
  if (tt.price !== 0)
    return { status: "error", message: "Ten bilet wymaga płatności." };

  const salesWindow = isWithinWindow(tt.sales_start, tt.sales_end);
  if (salesWindow === "before")
    return { status: "error", message: "Sprzedaż jeszcze nie rozpoczęta." };
  if (salesWindow === "after")
    return { status: "error", message: "Sprzedaż zakończona." };

  return issueFreeTicket({
    event,
    slug,
    ticketType: tt,
    firstName: firstName.trim(),
    lastName: lastName.trim(),
    email: email.trim(),
    marketingConsent,
    discountCodeId: null,
    profile,
  });
}

/**
 * Zamówienie bez płatności (bilet darmowy albo rabat 100%): rezerwacja puli, uczestnik, zamówienie
 * opłacone na 0 zł, bilet, mail, ciasteczko i przekierowanie. Status uczestnika jak przy zwykłej
 * rejestracji: przy wydarzeniu z zatwierdzaniem — „pending” i mail o oczekiwaniu. Odrzucenie
 * zgłoszenia zwalnia miejsce w puli i użycie kodu (release_rejected_attendee_tickets).
 * Wywoływać po walidacji wydarzenia, typu biletu, duplikatu i limitu uczestników.
 */
async function issueFreeTicket(params: {
  event: Event;
  slug: string;
  ticketType: { id: string; price: number; quantity_total: number | null };
  firstName: string;
  lastName: string;
  email: string;
  marketingConsent: boolean;
  discountCodeId: string | null;
  /** Dane profilu z formularza kasy (obowiązkowe pola organizatora). */
  profile?: AttendeeProfile | null;
}): Promise<FreeCheckoutState> {
  const { event, slug, ticketType: tt, marketingConsent, discountCodeId } = params;
  const supabase = createAdminClient();
  const eventId = event.id;
  const ticketTypeId = tt.id;
  const trimmedEmail = params.email;
  const trimmedFirst = params.firstName;
  const trimmedLast = params.lastName;
  const now = new Date().toISOString();
  const attendeeStatus = initialAttendeeStatus(event.requires_approval);

  // 2. Atomic quantity reservation (prevents oversell)
  if (tt.quantity_total !== null) {
    const { data: reserved, error: reserveError } = await supabase
      .rpc("try_reserve_ticket_quantity", {
        p_ticket_type_id: ticketTypeId,
        p_quantity: 1,
      });
    // Błąd bazy to nie „brak miejsc”. Bez wyjątku: wywołujący (rabat 100%) musi oddać użycie kodu.
    if (reserveError) {
      console.error("[checkout] ticket reservation failed:", reserveError.code ?? "unknown");
      return TRANSIENT_STATE;
    }
    if (!reserved)
      return { status: "error", message: "Brak dostępnych miejsc." };
  }

  // 3. Create attendee
  const { data: attendee, error: attError } = await supabase
    .from("attendees")
    .insert({
      event_id: eventId,
      first_name: trimmedFirst,
      last_name: trimmedLast,
      email: trimmedEmail,
      gdpr_consent_at: now,
      marketing_consent: marketingConsent,
      status: attendeeStatus,
      ...nonEmptyProfile(params.profile ?? null),
    })
    .select("id, qr_code_token, check_in_token")
    .single();

  if (attError || !attendee) {
    // Release reservation if attendee creation fails
    if (tt.quantity_total !== null) {
      await supabase.rpc("unreserve_ticket_quantity", {
        p_ticket_type_id: ticketTypeId,
        p_quantity: 1,
      });
    }
    // Równoległa rejestracja tego samego adresu (unikalny indeks w bazie): miejsce już oddane,
    // odpowiedź jak przy duplikacie wykrytym przed rezerwacją. Wywołujący (rabat 100%) oddaje
    // też użycie kodu.
    if (isActiveEmailConflict(attError)) {
      const conflictMessage = await handleDuplicateRegistration({
        eventId,
        slug: event.slug,
        email: trimmedEmail,
        headers: await headers(),
      });
      return { status: "already_registered", message: conflictMessage ?? DUPLICATE_REGISTRATION_ERROR_MESSAGE };
    }
    return { status: "error", message: "Nie udało się zarejestrować. Spróbuj ponownie." };
  }

  // 4. Create order (free → immediately paid)
  const sessionId = `free_${attendee.id}_${ticketTypeId}`;
  const { data: order, error: orderError } = await supabase
    .from("orders")
    .insert({
      event_id: eventId,
      buyer_name: `${trimmedFirst} ${trimmedLast}`,
      buyer_first_name: trimmedFirst,
      buyer_last_name: trimmedLast,
      buyer_email: trimmedEmail,
      marketing_consent: marketingConsent,
      status: "paid",
      total_amount: 0,
      currency: "PLN",
      p24_session_id: sessionId,
      paid_at: now,
      discount_code_id: discountCodeId,
    })
    .select("id")
    .single();

  if (orderError || !order) {
    // Cleanup
    if (tt.quantity_total !== null) {
      await supabase.rpc("unreserve_ticket_quantity", {
        p_ticket_type_id: ticketTypeId,
        p_quantity: 1,
      });
    }
    await supabase.from("attendees").delete().eq("id", attendee.id);
    return { status: "error", message: "Nie udało się zarejestrować. Spróbuj ponownie." };
  }

  // 5–6. Pozycja zamówienia i bilet (ticket_token = check_in_token — skaner recepcji bez zmian).
  // Oba zapisy zależą tylko od zamówienia, więc idą równolegle.
  const [{ error: itemError }, { error: ticketError }] = await Promise.all([
    supabase.from("order_items").insert({
      order_id: order.id,
      ticket_type_id: ticketTypeId,
      quantity: 1,
      unit_price: tt.price,
      line_total: 0,
    }),
    supabase.from("tickets").insert({
      order_id: order.id,
      ticket_type_id: ticketTypeId,
      event_id: eventId,
      holder_name: `${trimmedFirst} ${trimmedLast}`,
      holder_email: trimmedEmail,
      ticket_token: attendee.check_in_token,
      attendee_id: attendee.id,
      status: "valid",
    }),
  ]);

  if (itemError || ticketError) {
    // Bez pozycji albo biletu zamówienie jest niespójne (zaniżona sprzedaż, brak QR na recepcji):
    // sprzątamy wszystko i prosimy o ponowienie. Usunięcie zamówienia kasuje też order_items
    // i tickets (ON DELETE CASCADE). Wywołujący (rabat 100%) oddaje użycie kodu. Bez maila i cookie.
    console.error("[checkout] free ticket write failed:", (itemError ?? ticketError)?.code ?? "unknown");
    const { error: orderDeleteError } = await supabase.from("orders").delete().eq("id", order.id);
    if (orderDeleteError) {
      // Zamówienie zostało w bazie: nie oddajemy miejsca ani użycia kodu i nie usuwamy uczestnika
      // (zamówienie na niego wskazuje). Tylko kod błędu w logu.
      console.error("[checkout] free order cleanup failed:", orderDeleteError.code ?? "unknown");
      const state: FreeCheckoutState = { ...TRANSIENT_STATE };
      orderCleanupFailedStates.add(state);
      return state;
    }
    if (tt.quantity_total !== null) {
      await supabase.rpc("unreserve_ticket_quantity", {
        p_ticket_type_id: ticketTypeId,
        p_quantity: 1,
      });
    }
    await supabase.from("attendees").delete().eq("id", attendee.id);
    return TRANSIENT_STATE;
  }

  // 7. Mail z biletem przez kolejkę, wysyłka po odpowiedzi (best-effort, nigdy nie rzuca) —
  // przy zatwierdzaniu: mail o oczekiwaniu, bez QR.
  const headersList = await headers();
  const origin = getOrigin(headersList);
  await queueAttendeeEmail({
    kind: attendeeStatus === "pending" ? "attendee_pending" : "attendee_confirmation",
    eventId: event.id,
    attendeeId: attendee.id,
    to: trimmedEmail,
    firstName: trimmedFirst,
    templateType: "registration_confirmed",
    origin,
  });

  // 8. Set cookie
  const cookieStore = await cookies();
  setAttendeeSessionCookie(cookieStore, eventId, attendee.qr_code_token);

  // Oczekujący na zatwierdzenie: ta sama strona co po zwykłej rejestracji z zatwierdzaniem.
  redirect(buildEventInternalPath(
    slug,
    attendeeStatus === "pending"
      ? `/welcome?name=${encodeURIComponent(trimmedFirst)}&status=pending`
      : `/checkout/success?name=${encodeURIComponent(trimmedFirst)}`,
    origin,
  ));
}

// ---- Paid checkout (P24) ---------------------------------------------------

export type PaidCheckoutState = {
  status: "idle" | "error" | "already_registered";
  message?: string;
  /** Chwilowy problem z bazą — ponowienie za chwilę ma sens. */
  retryable?: boolean;
};

/**
 * Validates discount code server-side.
 * Returns { discountAmount, codeId } or error string.
 */
async function validateDiscountCode(
  eventId: string,
  code: string,
  ticketTypeId: string,
  unitPrice: number,
): Promise<{ discountAmount: number; codeId: string } | string> {
  const supabase = createAdminClient();

  const { data: dc, error: dcError } = await supabase
    .from("discount_codes")
    .select("*")
    .eq("event_id", eventId)
    // Dokładne porównanie: kody są zapisywane wielkimi literami. Bez LIKE, bo PostgREST
    // traktuje „*” jak „%”, a symbol wieloznaczny pozwalał użyć kodu bez jego znajomości.
    .eq("code", code.trim().toUpperCase())
    .eq("enabled", true)
    .maybeSingle();
  // Błąd bazy to nie „nieprawidłowy kod”.
  throwIfDbError("discount code", dcError);

  if (!dc) return "Nieprawidłowy kod rabatowy.";
  const validity = isWithinWindow(dc.valid_from, dc.valid_until);
  if (validity === "before") return "Kod rabatowy jeszcze nieaktywny.";
  if (validity === "after") return "Kod rabatowy wygasł.";
  if (dc.ticket_type_id && dc.ticket_type_id !== ticketTypeId)
    return "Kod nie dotyczy wybranego typu biletu.";

  // Limit użyć: potwierdzone użycia (uses_count rośnie dopiero po płatności) + trwające płatności
  // z tym kodem. To wczesna, czytelna odpowiedź; wiążące sprawdzenie odbywa się atomowo przy
  // tworzeniu zamówienia (create_pending_order_with_discount / try_use_discount_code).
  if (dc.max_uses !== null) {
    const cutoff = new Date(Date.now() - PENDING_ORDER_TTL_MINUTES * 60 * 1000).toISOString();
    const { count, error: pendingError } = await supabase
      .from("orders")
      .select("id", { count: "exact", head: true })
      .eq("discount_code_id", dc.id)
      .eq("status", "pending")
      .gte("created_at", cutoff);
    throwIfDbError("discount pending orders", pendingError);
    if (!hasDiscountUsesLeft(dc, count ?? 0)) return "Kod rabatowy wyczerpany.";
  }

  return { discountAmount: computeDiscountAmount(unitPrice, dc), codeId: dc.id };
}

export async function startPaidCheckout(
  eventId: string,
  slug: string,
  ticketTypeId: string,
  prev: PaidCheckoutState,
  formData: FormData,
): Promise<PaidCheckoutState> {
  return withTransientDbErrors("paid", () => startPaidCheckoutUnsafe(eventId, slug, ticketTypeId, prev, formData));
}

async function startPaidCheckoutUnsafe(
  eventId: string,
  slug: string,
  ticketTypeId: string,
  _prev: PaidCheckoutState,
  formData: FormData,
): Promise<PaidCheckoutState> {
  const firstName = formData.get("first_name");
  const lastName = formData.get("last_name");
  const email = formData.get("email");
  const gdprConsent = formData.get("gdpr_consent");
  const discountCodeRaw = formData.get("discount_code");

  if (typeof firstName !== "string" || !firstName.trim())
    return { status: "error", message: "Podaj imię." };
  if (typeof lastName !== "string" || !lastName.trim())
    return { status: "error", message: "Podaj nazwisko." };
  if (typeof email !== "string" || !EMAIL_PATTERN.test(email.trim()))
    return { status: "error", message: "Podaj poprawny adres email." };
  if (fieldsTooLong(firstName, lastName, email))
    return { status: "error", message: TOO_LONG_MESSAGE };
  if (!gdprConsent)
    return { status: "error", message: "Zgoda na przetwarzanie danych jest wymagana." };
  // Prośba o fakturę: walidacja po stronie serwera przed jakimkolwiek zapisem (formularz bywa obchodzony).
  // Z kodem rabatowym błąd czeka na wyliczenie kwoty: przy rabacie 100% faktury nie ma, więc błędne
  // dane faktury nie mogą blokować biletu (zwracamy go dopiero w ścieżce płatnej, przed rezerwacją).
  const invoice = parseInvoiceForm(formData, email);
  const hasDiscountCode = typeof discountCodeRaw === "string" && discountCodeRaw.trim() !== "";
  if (!invoice.ok && !hasDiscountCode) return { status: "error", message: invoice.message };

  const supabase = createAdminClient();
  const trimmedEmail = email.trim();
  const trimmedFirst = firstName.trim();
  const trimmedLast = lastName.trim();
  const marketingConsent = formData.get("marketing_consent") === "on";

  // 1. Verify event
  const { data: event, error: eventError } = await supabase
    .from("events")
    .select("*")
    .eq("id", eventId)
    .is("deleted_at", null)
    .maybeSingle<Event>();
  throwIfDbError("checkout event", eventError);
  if (!event) return { status: "error", message: "Wydarzenie nie istnieje." };
  const paidUnavailable = getRegistrationUnavailableReason(event);
  const profile = profileFromForm(formData);
  const missingPaid = missingFieldMessage(missingRequiredFields(parseRequiredFields(event.required_attendee_fields), profile));
  if (paidUnavailable) return { status: "error", message: paidUnavailable };
  if (missingPaid) return { status: "error", message: missingPaid };
  if (!(await hasFeature(event.organization_id, "tickets_paid")))
    return { status: "error", message: "Sprzedaż biletów płatnych jest niedostępna dla tego wydarzenia." };

  // Limit prób (e-mail i IP) przed duplikatem, kodem rabatowym (także 100% → bilet bez płatności),
  // rezerwacją puli, zamówieniem i P24. Jedno wywołanie na żądanie.
  if (!(await checkRegistrationRateLimit({ eventId: event.id, email: trimmedEmail, headers: await headers() })))
    return RATE_LIMITED_STATE;

  // Ten sam adres już zarejestrowany w tym wydarzeniu → bez rezerwacji puli i bez zamówienia,
  // link do panelu (jak „Wejdź ponownie”). Baza dopuszcza jednego aktywnego uczestnika na adres,
  // więc opłacone zamówienie dla takiego adresu i tak nie dałoby biletu.
  const duplicateMessage = await handleDuplicateRegistration({
    eventId: event.id,
    slug: event.slug,
    email: trimmedEmail,
    headers: await headers(),
  });
  if (duplicateMessage) return { status: "already_registered", message: duplicateMessage };

  if (await isAttendeeLimitReached(event, { includePendingOrders: true }))
    return { status: "error", message: ATTENDEE_LIMIT_MESSAGE };

  // 2. Verify ticket type server-side (price never from client)
  const { data: tt, error: ttError } = await supabase
    .from("ticket_types")
    .select("*")
    .eq("id", ticketTypeId)
    .eq("event_id", eventId)
    .eq("enabled", true)
    .maybeSingle();
  throwIfDbError("checkout ticket type", ttError);

  if (!tt) return { status: "error", message: "Typ biletu niedostępny." };
  if (tt.price === 0) return { status: "error", message: "Użyj formularza dla biletów darmowych." };
  const salesWindow = isWithinWindow(tt.sales_start, tt.sales_end);
  if (salesWindow === "before") return { status: "error", message: "Sprzedaż jeszcze nie rozpoczęta." };
  if (salesWindow === "after") return { status: "error", message: "Sprzedaż zakończona." };

  // 3. Discount code (server-side validation)
  let discountAmount = 0;
  let discountCodeId: string | null = null;
  if (typeof discountCodeRaw === "string" && discountCodeRaw.trim()) {
    const result = await validateDiscountCode(eventId, discountCodeRaw.trim(), ticketTypeId, tt.price);
    if (typeof result === "string") return { status: "error", message: result };
    discountAmount = result.discountAmount;
    discountCodeId = result.codeId;
  }

  const totalAmount = totalAfterDiscount(tt.price, discountAmount);

  // 4. Rabat pokrywa całą cenę (np. kod dla prelegenta): zamówienie bez płatności, bez P24
  // (bramka odrzuca transakcje na 0 zł). Użycie kodu liczone od razu, atomowo z limitem.
  // Duplikat adresu sprawdzony wyżej (przed limitem uczestników). Zamówienie na 0 zł nie ma
  // faktury — dane z formularza faktury są wtedy pomijane.
  if (totalAmount <= 0 && discountCodeId) {
    const { data: codeUsed, error: codeUseError } = await supabase.rpc("try_use_discount_code", { p_code_id: discountCodeId });
    // Błąd bazy to nie „kod wyczerpany”.
    if (codeUseError) {
      console.error("[checkout] discount code use failed:", codeUseError.code ?? "unknown");
      return TRANSIENT_STATE;
    }
    if (!codeUsed) return { status: "error", message: "Kod rabatowy wyczerpany." };

    // issueFreeTicket kończy się przekierowaniem; zwrócony stan oznacza błąd → oddajemy użycie kodu.
    const failed = await issueFreeTicket({
      event,
      slug,
      ticketType: tt,
      firstName: trimmedFirst,
      lastName: trimmedLast,
      email: trimmedEmail,
      marketingConsent,
      discountCodeId,
      profile,
    });
    // Zamówienie z kodem zostało w bazie (nieudane sprzątanie) — użycie kodu zostaje.
    if (!orderCleanupFailedStates.has(failed)) {
      await supabase.rpc("release_discount_code_use", { p_code_id: discountCodeId });
    }
    return failed.status === "already_registered"
      ? failed
      : { status: "error", message: failed.message, ...(failed.retryable ? { retryable: true } : {}) };
  }

  if (!invoice.ok) return { status: "error", message: invoice.message };

  // 5. Payment config (tylko gdy jest co płacić)
  const cfg = await getPaymentConfig(event.organization_id);
  if (!cfg || !cfg.enabled)
    return { status: "error", message: "Płatności nie są skonfigurowane dla tego wydarzenia." };

  // 6. Atomic quantity reservation
  if (tt.quantity_total !== null) {
    const { data: reserved, error: reserveError } = await supabase.rpc("try_reserve_ticket_quantity", {
      p_ticket_type_id: ticketTypeId,
      p_quantity: 1,
    });
    // Błąd bazy to nie „brak miejsc”.
    if (reserveError) {
      console.error("[checkout] ticket reservation failed:", reserveError.code ?? "unknown");
      return TRANSIENT_STATE;
    }
    if (!reserved) return { status: "error", message: "Brak dostępnych miejsc." };
  }

  // 7. Create pending order (imię, nazwisko i zgoda marketingowa trafią na bilet po płatności)
  const sessionId = `p24_${randomUUID()}`;
  let order: { id: string } | null = null;
  let orderError: unknown = null;
  if (discountCodeId) {
    // Z kodem: limit max_uses sprawdzany i zamówienie tworzone w jednej transakcji (blokada
    // wiersza kodu), więc równoległe zakupy nie przekroczą limitu. NULL = kod wyczerpany.
    const { data: orderId, error } = await supabase.rpc("create_pending_order_with_discount", {
      p_event_id: eventId,
      p_discount_code_id: discountCodeId,
      p_buyer_first_name: trimmedFirst,
      p_buyer_last_name: trimmedLast,
      p_buyer_email: trimmedEmail,
      p_marketing_consent: marketingConsent,
      p_total_amount: totalAmount,
      p_p24_session_id: sessionId,
    });
    if (!error && !orderId) {
      if (tt.quantity_total !== null) {
        await supabase.rpc("unreserve_ticket_quantity", { p_ticket_type_id: ticketTypeId, p_quantity: 1 });
      }
      return { status: "error", message: "Kod rabatowy wyczerpany." };
    }
    order = typeof orderId === "string" ? { id: orderId } : null;
    orderError = error;
  } else {
    const inserted = await supabase
      .from("orders")
      .insert({
        event_id: eventId,
        buyer_name: `${trimmedFirst} ${trimmedLast}`,
        buyer_first_name: trimmedFirst,
        buyer_last_name: trimmedLast,
        buyer_email: trimmedEmail,
        marketing_consent: marketingConsent,
        status: "pending",
        total_amount: totalAmount,
        currency: "PLN",
        p24_session_id: sessionId,
        discount_code_id: null,
        invoice_data: invoice.data,
      })
      .select("id")
      .single();
    order = inserted.data;
    orderError = inserted.error;
  }

  if (orderError || !order) {
    if (tt.quantity_total !== null) {
      await supabase.rpc("unreserve_ticket_quantity", { p_ticket_type_id: ticketTypeId, p_quantity: 1 });
    }
    return { status: "error", message: "Nie udało się utworzyć zamówienia. Spróbuj ponownie." };
  }

  // Dane do faktury przy kodzie rabatowym: funkcja SQL ich nie przyjmuje, więc zapis osobno.
  // Kupujący poprosił o fakturę — bez zapisu nie przechodzimy do płatności (zamówienie
  // oznaczone jako nieudane, miejsce wraca do puli; licznik kodu rośnie dopiero po płatności).
  if (discountCodeId && invoice.data) {
    const { error: invoiceError } = await supabase
      .from("orders")
      .update({ invoice_data: invoice.data })
      .eq("id", order.id);
    if (invoiceError) {
      console.error("[checkout] invoice data save failed:", invoiceError.code ?? "unknown");
      await failPendingOrder(supabase, order.id, tt.quantity_total !== null ? ticketTypeId : null);
      return TRANSIENT_STATE;
    }
  }

  // Dane profilu z kasy — na uczestnika trafią po opłaceniu (webhook). Brak kolumny przed
  // migracją albo błąd zapisu nie blokuje zakupu (uczestnik uzupełni profil w panelu).
  if (Object.keys(nonEmptyProfile(profile)).length > 0) {
    const { error: profileError } = await supabase.from("orders").update({ buyer_profile: profile }).eq("id", order.id);
    if (profileError) console.error("[checkout] buyer_profile save failed:", profileError.message);
  }

  // 7. Create order item (price snapshot)
  const { error: itemError } = await supabase.from("order_items").insert({
    order_id: order.id,
    ticket_type_id: ticketTypeId,
    quantity: 1,
    unit_price: tt.price,
    line_total: totalAmount,
  });
  if (itemError) {
    // Zamówienie bez pozycji trzymałoby miejsce na zawsze: przy wygasaniu miejsca wracają do puli
    // według pozycji. Oznaczamy je jako nieudane i dopiero wtedy oddajemy rezerwację. Gdy nie uda się
    // nawet zmiana statusu, miejsce zostaje zajęte (bezpieczniej niż nadsprzedaż) — nocna kontrola
    // puli (reconcile_ticket_pools) je odda. Tylko kody błędów w logu.
    console.error("[checkout] order item write failed:", itemError.code ?? "unknown");
    await failPendingOrder(supabase, order.id, tt.quantity_total !== null ? ticketTypeId : null);
    return TRANSIENT_STATE;
  }

  // Licznik użyć kodu rośnie dopiero po potwierdzeniu płatności (confirm_paid_order w webhooku).

  // 9. Register P24 transaction
  const headersList = await headers();
  const origin = getOrigin(headersList);
  const appUrl = process.env.NEXT_PUBLIC_APP_URL ?? origin;
  const returnBase = process.env.NEXT_PUBLIC_APP_URL
    ? `${process.env.NEXT_PUBLIC_APP_URL}/e/${slug}`
    : buildEventApexUrl(slug, origin);

  const p24Result = await registerTransaction(cfg, {
    sessionId,
    amount: totalAmount,
    description: `${event.name}: ${tt.name}`,
    email: trimmedEmail,
    urlReturn: `${returnBase}/checkout/return?sessionId=${encodeURIComponent(sessionId)}`,
    urlStatus: `${appUrl}/api/p24/webhook`,
  });

  if (!p24Result.ok) {
    // Cancel order + unreserve on P24 failure
    await supabase.from("orders").update({ status: "failed" }).eq("id", order.id);
    if (tt.quantity_total !== null) {
      await supabase.rpc("unreserve_ticket_quantity", { p_ticket_type_id: ticketTypeId, p_quantity: 1 });
    }
    return { status: "error", message: `Błąd rejestracji płatności: ${p24Result.error}` };
  }

  // 10. Save token on order
  await supabase
    .from("orders")
    .update({ p24_token: p24Result.data.token })
    .eq("id", order.id);

  // 11. Ta przeglądarka rozpoczęła płatność: po jej potwierdzeniu strona powrotu może ją
  // zalogować jako uczestnika (checkout/return/panel), jak przy bilecie darmowym.
  const cookieStore = await cookies();
  cookieStore.set(CHECKOUT_SESSION_COOKIE, sessionId, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: CHECKOUT_SESSION_MAX_AGE_SECONDS,
  });

  // 12. Redirect to P24 payment page
  const base = getP24BaseUrl(cfg.sandbox);
  redirect(`${base}/trnRequest/${p24Result.data.token}`);
}

/**
 * Oczekujące zamówienie, którego nie da się dokończyć (np. brak pozycji albo danych do faktury):
 * status 'failed', a dopiero po udanej zmianie statusu zwolnienie miejsca w puli (typ z limitem).
 * Gdy nie uda się nawet zmiana statusu, miejsce zostaje zajęte (bezpieczniej niż nadsprzedaż) —
 * nocna kontrola puli (reconcile_ticket_pools) je odda. Tylko kody błędów w logu.
 */
async function failPendingOrder(
  supabase: ReturnType<typeof createAdminClient>,
  orderId: string,
  limitedTicketTypeId: string | null,
): Promise<void> {
  const { data: marked, error: markError } = await supabase
    .from("orders")
    .update({ status: "failed" })
    .eq("id", orderId)
    .eq("status", "pending")
    .select("id");
  if (markError) {
    console.error("[checkout] failed order mark failed:", markError.code ?? "unknown");
  } else if (limitedTicketTypeId && Array.isArray(marked) && marked.length > 0) {
    const { error: unreserveError } = await supabase.rpc("unreserve_ticket_quantity", {
      p_ticket_type_id: limitedTicketTypeId,
      p_quantity: 1,
    });
    if (unreserveError) console.error("[checkout] seat release failed:", unreserveError.code ?? "unknown");
  }
}
