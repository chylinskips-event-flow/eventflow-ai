import { headers } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { getEventBySlugForRegistration, getRegistrationUnavailableReason } from "@/lib/events";
import { getOrigin } from "@/lib/request-origin";
import { buildEventInternalPath } from "@/lib/event-url";
import { getPublicTicketTypes, isTicketTypeSellable } from "@/lib/tickets";
import { hasFeature } from "@/lib/entitlements";
import { Calendar } from "lucide-react";
import { formatDate } from "@/lib/format";
import { Badge } from "@/components/ui/badge";
import { EventLogo } from "../event-logo";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { CheckoutForm } from "./checkout-form";

export default async function CheckoutPage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ ticket?: string }>;
}) {
  const { slug } = await params;
  const { ticket: ticketTypeId } = await searchParams;
  const origin = getOrigin(await headers());

  if (!ticketTypeId) redirect(buildEventInternalPath(slug, "", origin) || "/");

  const event = await getEventBySlugForRegistration(slug);
  if (!event) notFound();

  const unavailableReason = getRegistrationUnavailableReason(event);
  if (unavailableReason) {
    return (
      <main className="flex min-h-screen flex-col items-center justify-center p-4">
        <Card className="w-full max-w-sm">
          <CardHeader>
            <CardTitle>{event.name}</CardTitle>
          </CardHeader>
          <CardContent>
            <p className="text-muted-foreground">{unavailableReason}</p>
          </CardContent>
        </Card>
      </main>
    );
  }

  const ticketTypes = await getPublicTicketTypes(event.id);
  const found = ticketTypes.find((t) => t.id === ticketTypeId);
  // Płatny bilet bez sprzedaży płatnych biletów w planie organizatora: niedostępny od razu,
  // zamiast błędu dopiero po wypełnieniu formularza.
  const ticket =
    found && isTicketTypeSellable(found, found.price === 0 || (await hasFeature(event.organization_id, "tickets_paid")))
      ? found
      : undefined;

  if (!ticket) {
    return (
      <main className="flex min-h-screen flex-col items-center justify-center p-4">
        <Card className="w-full max-w-sm">
          <CardHeader>
            <CardTitle>Bilet niedostępny</CardTitle>
          </CardHeader>
          <CardContent>
            <p className="text-muted-foreground">
              Wybrany typ biletu nie jest już dostępny.
            </p>
          </CardContent>
        </Card>
      </main>
    );
  }

  return (
    <main className="flex min-h-screen flex-col items-center justify-center gap-4 px-4 py-8 sm:px-8">
      <div className="flex w-full max-w-2xl flex-col gap-2">
        <EventLogo event={event} className="mb-2 object-left" />
        <Badge variant="secondary" className="w-fit">
          {ticket.price === 0 ? "REJESTRACJA — BILET BEZPŁATNY" : "KUP BILET"}
        </Badge>
        <h1 className="text-2xl font-semibold">{event.name}</h1>
        {event.starts_at && (
          <p className="flex items-center gap-1.5 text-sm text-muted-foreground">
            <Calendar className="size-4 shrink-0" />
            {formatDate(event.starts_at, event.timezone)}
          </p>
        )}
      </div>
      <CheckoutForm eventId={event.id} slug={slug} ticket={ticket} />
    </main>
  );
}
