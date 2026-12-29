import { cookies } from "next/headers";
import { createAdminClient } from "@/lib/supabase/admin";
import type { Attendee } from "@/lib/attendees";
import type { Event } from "@/lib/events";
import {
  ATTENDEE_TOKEN_COOKIE,
  attendeeCookieName,
  clearAttendeeSession,
  getAttendeeByTokenAndSlug,
  getCurrentAttendee,
} from "@/lib/attendee-session";
import { clientIpFromHeaders } from "@/lib/access-link-core";
import { cancelCookieName, cancelCookieOptions } from "@/lib/cancel-link";
import { isTransientDbError } from "@/lib/db-errors";
import { consumeRateLimit, type RateLimitRule } from "@/lib/rate-limit-core";
import { registrationIpLimits } from "@/lib/registration-rate-limit";
import type { DeletionEffect } from "@/lib/no-show-core";
import { getCancellationAccess, getDeletionEffect } from "@/lib/registration-terms";

// Strona „Odwołaj rezerwację”: czyją rezerwację pokazać i odwołać. Tożsamość wyłącznie z cookie
// (link z maila albo sesja uczestnika), nigdy z adresu ani z formularza.

const isActive = (a: Attendee | null): a is Attendee => a?.status === "approved" || a?.status === "pending";

/**
 * Rezerwacja, której dotyczy strona odwołania; null = nie rozpoznaliśmy nikogo. Kolejność:
 * 1. aktywna rezerwacja z linku w mailu (ktoś mógł właśnie otworzyć link innej osoby niż zalogowana),
 * 2. sesja uczestnika,
 * 3. rezerwacja już nieaktywna (do pokazania, że odwołanie się udało).
 * `justCancelled` (strona po udanym odwołaniu): najpierw odwołana rezerwacja z cookie linku, żeby zamiast
 * potwierdzenia nie pokazać formularza dla innej osoby zalogowanej w tej przeglądarce.
 * Błąd bazy → TransientDbError.
 */
export async function getCancellationAttendee(
  event: Pick<Event, "id" | "slug">,
  { justCancelled = false }: { justCancelled?: boolean } = {},
): Promise<Attendee | null> {
  const store = await cookies();
  const linkToken = store.get(cancelCookieName(event.id))?.value;
  const fromLink = linkToken ? await getAttendeeByTokenAndSlug(linkToken, event.slug) : null;
  if (justCancelled && fromLink?.status === "rejected" && fromLink.cancelled_at) return fromLink;
  if (isActive(fromLink)) return fromLink;

  const current = await getCurrentAttendee(event.slug);
  if (current) return current;
  if (fromLink) return fromLink;

  const sessionToken = store.get(attendeeCookieName(event.id))?.value;
  return sessionToken ? getAttendeeByTokenAndSlug(sessionToken, event.slug) : null;
}

/**
 * Po odwołaniu: koniec sesji tej osoby (sesja innego uczestnika w tej przeglądarce zostaje), a token
 * trafia do krótkiego cookie strony odwołania, żeby mogła pokazać potwierdzenie.
 */
export async function finishCancellationSession(eventId: string, token: string): Promise<void> {
  const store = await cookies();
  const session = store.get(attendeeCookieName(eventId))?.value ?? store.get(ATTENDEE_TOKEN_COOKIE)?.value;
  if (session === token) await clearAttendeeSession(eventId, token);
  store.set(cancelCookieName(eventId), token, cancelCookieOptions());
}

/** Czy pokazać w panelu link do odwołania. Błąd bazy nie wywraca strony — link jest też w mailu. */
export async function canCancelRegistration(event: Event, attendee: Attendee): Promise<boolean> {
  try {
    return (await getCancellationAccess(event, attendee)).offered;
  } catch (error) {
    if (!isTransientDbError(error)) throw error;
    console.error("[cancel] access check failed:", error.code || "unknown");
    return false;
  }
}

/** Skutek „Usuń moje dane” do opisania w profilu. Przy błędzie bazy bez dopisku; akcja i tak sprawdza sama. */
export async function profileDeletionEffect(event: Event, attendee: Attendee): Promise<DeletionEffect> {
  try {
    return await getDeletionEffect(event, attendee);
  } catch (error) {
    if (!isTransientDbError(error)) throw error;
    console.error("[cancel] deletion check failed:", error.code || "unknown");
    return "none";
  }
}

const WINDOW_SECONDS = 10 * 60;
const MAX_PER_ATTENDEE = 10;

/** true = można odwoływać. Limit na rezerwację i na IP (jak przy rejestracji); błąd limitera nie blokuje. */
export async function checkCancellationRateLimit(p: {
  eventId: string;
  attendeeId: string;
  headers: Pick<Headers, "get">;
}): Promise<boolean> {
  const rules: RateLimitRule[] = [{ name: "attendee", value: p.attendeeId, limit: MAX_PER_ATTENDEE }];
  const ip = clientIpFromHeaders(p.headers);
  if (ip !== "unknown") {
    rules.push({ name: "ip_event", value: `${p.eventId}:${ip}`, limit: registrationIpLimits().perEvent });
  }
  const admin = createAdminClient();
  const decision = await consumeRateLimit((args) => admin.rpc("try_consume_rate_limit", args), {
    scope: "attendee_cancel",
    windowSeconds: WINDOW_SECONDS,
    rules,
  });
  return decision.allowed;
}
