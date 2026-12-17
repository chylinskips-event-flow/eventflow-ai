import { after } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { isEventSuspended } from "@/lib/supabase/middleware";
import { getEventBySlugForRegistration } from "@/lib/events";
import { getOrigin } from "@/lib/request-origin";
import { sendAttendeeAccessLinkEmail } from "@/lib/email/attendee-access-link";
import {
  ACCESS_LINK_RETENTION_HOURS,
  clientIpFromHeaders,
  requestAccessLinkCore,
  type AccessLinkState,
} from "@/lib/access-link-core";

const TABLE = "attendee_access_link_requests";
// Górna granica linków w jednym mailu (kilka rekordów na jeden adres — np. bilety dla zespołu).
const MAX_LINKS_PER_EMAIL = 20;

/** ilike bez symboli wieloznacznych — porównanie adresu bez względu na wielkość liter. */
export function escapeLike(value: string): string {
  return value.replace(/[\\%_]/g, (c) => "\\" + c);
}

/**
 * „Wejdź ponownie” z prawdziwymi zależnościami (Supabase, Resend, after()). Wspólne dla
 * formularza /e/{slug}/wejdz i dla ponownej rejestracji na ten sam adres (te same limity).
 */
export async function requestAccessLinkForEmail(params: {
  slug: string;
  email: unknown;
  headers: Headers;
}): Promise<AccessLinkState> {
  const origin = getOrigin(params.headers);
  const supabase = createAdminClient();

  return requestAccessLinkCore(
    {
      findEvent: getEventBySlugForRegistration,
      isSuspended: isEventSuspended,
      // Sprawdzenie limitu i zapis w jednej transakcji (migracja 20261124120000).
      tryRecord: async ({ eventId, emailHash, ipHash, since, maxPerEmail, maxPerIp }) => {
        const { data, error } = await supabase.rpc("try_record_access_link_request", {
          p_event_id: eventId,
          p_email_hash: emailHash,
          p_ip_hash: ipHash,
          p_since: since.toISOString(),
          p_max_email: maxPerEmail,
          p_max_ip: maxPerIp,
        });
        if (error) throw error;
        return data === true;
      },
      findApprovedAttendees: async (eventId, email) => {
        const { data, error } = await supabase
          .from("attendees")
          .select("first_name, last_name, email, qr_code_token, created_at")
          .eq("event_id", eventId)
          .eq("status", "approved")
          .ilike("email", escapeLike(email))
          .order("created_at", { ascending: true })
          .limit(MAX_LINKS_PER_EMAIL);
        if (error) throw error;
        return data ?? [];
      },
      sendLinks: ({ attendees, event }) =>
        sendAttendeeAccessLinkEmail({
          to: attendees[0].email,
          eventName: event.name,
          eventSlug: event.slug,
          eventTimezone: event.timezone,
          eventPrimaryColor: event.primary_color,
          eventLogoUrl: event.logo_url,
          eventId: event.id,
          attendees,
          origin,
        }),
      schedule: (task) => after(task),
      now: () => new Date(),
    },
    { slug: params.slug, email: params.email, ip: clientIpFromHeaders(params.headers) },
  );
}

/**
 * Sprzątanie w cronie (cancel-pending-orders): wiersze limitu „Wejdź ponownie” starsze niż doba
 * (okno limitu to 15 min). Wcześniej robiło to każde żądanie. Nigdy nie rzuca; w logach tylko kod błędu.
 */
export async function purgeOldAccessLinkRequests(now: Date = new Date()): Promise<void> {
  const cutoff = new Date(now.getTime() - ACCESS_LINK_RETENTION_HOURS * 3_600_000).toISOString();
  try {
    const { error } = await createAdminClient().from(TABLE).delete().lt("created_at", cutoff);
    if (!error) return;
    if (error.code === "42P01" || error.code === "PGRST205") {
      console.warn(`[access-link] purge skipped: table missing (${error.code})`);
      return;
    }
    console.error(`[access-link] purge failed (${error.code ?? "unknown"})`);
  } catch (error) {
    console.error("[access-link] purge failed:", error instanceof Error ? error.name : "unknown");
  }
}
