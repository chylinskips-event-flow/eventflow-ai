import { notFound } from "next/navigation";
import { headers } from "next/headers";
import { getEventBySlugForRegistration } from "@/lib/events";
import { getEventRouteStatus } from "@/lib/supabase/middleware";
import { buildEventApexUrl } from "@/lib/event-url";
import { getOrigin } from "@/lib/request-origin";

/** Opublikowane (lub trwające) wydarzenie dla widoku osadzonego; inaczej 404. */
export async function loadEmbedEvent(slug: string) {
  const [event, route, origin] = await Promise.all([
    getEventBySlugForRegistration(slug),
    getEventRouteStatus(slug),
    headers().then(getOrigin),
  ]);
  if (!event || route.kind !== "ok" || (event.status !== "published" && event.status !== "live")) notFound();
  return { event, eventUrl: buildEventApexUrl(event.slug, origin) };
}
