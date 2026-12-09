import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { headers } from "next/headers";
import { ExternalLink, Ticket } from "lucide-react";
import { DEFAULT_INTEREST_OPTIONS, getEventBySlugForRegistration, getRegistrationUnavailableReason } from "@/lib/events";
import { getEventRouteStatus } from "@/lib/supabase/middleware";
import { eventUsesTickets } from "@/lib/tickets";
import { parseRequiredFields } from "@/lib/attendee-fields";
import { getEventThemeStyle } from "@/lib/event-theme";
import { pageStyleAttributes, parsePageStyle } from "@/lib/event-page-style";
import { buildEventApexUrl } from "@/lib/event-url";
import { getOrigin } from "@/lib/request-origin";
import { formatDateTimeRange } from "@/lib/format";
import { Button } from "@/components/ui/button";
import { RegisterForm } from "@/app/(participant)/e/[slug]/register/register-form";
import { EmbedFrame } from "./embed-frame";

export const metadata: Metadata = { title: "Rejestracja", robots: { index: false, follow: false } };

/**
 * Formularz rejestracji do osadzenia na stronie organizatora (ramka). Ta sama rejestracja co na
 * stronie wydarzenia: pola, zgody, akceptacja, mail z biletem i kodem QR. Bilety (także bezpłatne)
 * kupuje się na stronie wydarzenia w nowej karcie.
 */
export default async function EmbedRegisterPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const [event, route, origin] = await Promise.all([
    getEventBySlugForRegistration(slug),
    getEventRouteStatus(slug),
    headers().then(getOrigin),
  ]);
  if (!event || route.kind !== "ok" || (event.status !== "published" && event.status !== "live")) notFound();

  const eventUrl = buildEventApexUrl(event.slug, origin);
  const unavailable = getRegistrationUnavailableReason(event);
  const usesTickets = !unavailable && (await eventUsesTickets(event.id));
  const when = formatDateTimeRange(event.starts_at, event.ends_at, event.timezone);

  return (
    <div
      style={getEventThemeStyle(event.primary_color)}
      {...pageStyleAttributes(parsePageStyle(event.page_style))}
      className="bg-transparent p-1"
    >
      <EmbedFrame slug={event.slug} kind="view">
        <div className="mx-auto flex w-full max-w-2xl flex-col gap-3">
          {unavailable ? (
            <section className="rounded-2xl border bg-card p-5 text-sm shadow-sm">
              <h1 className="text-base font-semibold">{event.name}</h1>
              <p className="mt-1 text-muted-foreground">{unavailable}</p>
            </section>
          ) : usesTickets ? (
            <section className="flex flex-col gap-3 rounded-2xl border bg-card p-5 shadow-sm">
              <div>
                <h1 className="text-lg font-semibold">{event.name}</h1>
                {when && <p className="text-sm text-muted-foreground">{when}</p>}
              </div>
              <p className="text-sm text-muted-foreground">
                Na to wydarzenie obowiązują bilety. Wybierzesz je na stronie wydarzenia, która otworzy się w nowej karcie.
              </p>
              <Button asChild size="lg" className="w-fit">
                <a href={`${eventUrl}/checkout`} target="_blank" rel="noopener noreferrer">
                  <Ticket className="size-4" aria-hidden="true" />
                  Wybierz bilet
                  <ExternalLink className="size-4" aria-hidden="true" />
                </a>
              </Button>
            </section>
          ) : (
            <RegisterForm
              embed
              title={`Rejestracja: ${event.name}`}
              event={{
                id: event.id,
                slug: event.slug,
                name: event.name,
                requiredFields: parseRequiredFields(event.required_attendee_fields),
              }}
              interestOptions={event.interest_options ?? DEFAULT_INTEREST_OPTIONS}
            />
          )}
          <p className="text-center text-xs text-muted-foreground">
            <a
              href={event.external_site_url ?? eventUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="underline-offset-4 hover:underline"
            >
              {event.external_site_url ? "Oficjalna strona wydarzenia" : "Strona wydarzenia"}
            </a>
          </p>
        </div>
      </EmbedFrame>
    </div>
  );
}
