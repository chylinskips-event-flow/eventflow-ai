"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import {
  checkCancellationRateLimit,
  finishCancellationSession,
  getCancellationAttendee,
} from "@/lib/cancel-session";
import { CANCEL_PATH, CANCELLED_PARAM } from "@/lib/cancel-link";
import { isTransientDbError, TRANSIENT_MESSAGE } from "@/lib/db-errors";
import { buildEventInternalPath } from "@/lib/event-url";
import { getEventBySlugForRegistration } from "@/lib/events";
import { cancellationOutcome, type CancellationOutcome } from "@/lib/no-show-core";
import { cancelRegistrationAndNotify } from "@/lib/registration-cancel";
import { getCancellationAccess } from "@/lib/registration-terms";
import { getOrigin } from "@/lib/request-origin";
import {
  CANCEL_CHANGED_MESSAGE,
  CANCEL_NOW_LATE_MESSAGE,
  CANCEL_RATE_LIMITED_MESSAGE,
  CANCEL_UNKNOWN_MESSAGE,
  cancelResultMessage,
  notOfferedMessage,
} from "./messages";

/** outcome = aktualny skutek odwołania, gdy zmienił się od wyświetlenia strony. */
export type CancelState = { message: string | null; outcome?: CancellationOutcome };

/**
 * Uczestnik odwołuje swoją rezerwację. Tożsamość wyłącznie z cookie (getCancellationAttendee);
 * ukryte pole `registration` tylko potwierdza, że strona pokazywała tę samą rezerwację, a `outcome` —
 * że osoba widziała aktualny skutek (bezpłatnie albo po terminie). Sukces kończy się przekierowaniem
 * na tę samą stronę, która pokazuje potwierdzenie.
 */
export async function cancelMyRegistration(
  slug: string,
  _prev: CancelState,
  formData: FormData,
): Promise<CancelState> {
  const requestHeaders = await headers();
  const origin = getOrigin(requestHeaders);
  try {
    const event = await getEventBySlugForRegistration(slug);
    const attendee = event ? await getCancellationAttendee(event) : null;
    if (!event || !attendee) return { message: CANCEL_UNKNOWN_MESSAGE };
    if (formData.get("registration") !== attendee.id) return { message: CANCEL_CHANGED_MESSAGE };
    if (!(await checkCancellationRateLimit({ eventId: event.id, attendeeId: attendee.id, headers: requestHeaders }))) {
      return { message: CANCEL_RATE_LIMITED_MESSAGE };
    }

    // Już odwołana (drugie kliknięcie): bez komunikatu o błędzie, od razu potwierdzenie.
    if (!attendee.cancelled_at) {
      const access = await getCancellationAccess(event, attendee);
      if (!access.offered) return { message: notOfferedMessage(access.reason) };
      const outcome = cancellationOutcome(access.terms, event.timezone, new Date(), attendee.status === "pending", event);
      if (outcome.kind === "late" && formData.get("outcome") !== "late") {
        return { message: CANCEL_NOW_LATE_MESSAGE, outcome };
      }
      const { result } = await cancelRegistrationAndNotify({ eventId: event.id, attendee, origin });
      if (result !== "cancelled" && result !== "already_cancelled") return { message: cancelResultMessage(result) };
    }
    await finishCancellationSession(event.id, attendee.qr_code_token);
  } catch (error) {
    if (!isTransientDbError(error)) throw error;
    console.error("[cancel] failed:", error.code || "unknown");
    return { message: TRANSIENT_MESSAGE };
  }
  redirect(buildEventInternalPath(slug, `${CANCEL_PATH}?${CANCELLED_PARAM}=1`, origin));
}
