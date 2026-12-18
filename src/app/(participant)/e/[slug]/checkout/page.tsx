import { headers } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { getEventBySlugForRegistration, getRegistrationUnavailableReason } from "@/lib/events";
import { getOrigin } from "@/lib/request-origin";
import { buildEventInternalPath } from "@/lib/event-url";
import { getPublicTicketTypes, isTicketTypeSellable } from "@/lib/tickets";
import { hasFeature } from "@/lib/entitlements";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { EventFormShell } from "@/components/participant/event-form-shell";
import { CheckoutForm } from "./checkout-form";
import { parseRequiredFields } from "@/lib/attendee-fields";
import { DEFAULT_INTEREST_OPTIONS } from "@/lib/events";
import { getInvoiceIssuerName } from "@/lib/invoice-requests";
import { isGusBirEnabled } from "@/lib/gus-bir";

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

  const backHref = buildEventInternalPath(slug, "", origin) || "/";
  const unavailableReason = getRegistrationUnavailableReason(event);
  if (unavailableReason) {
    return (
      <EventFormShell event={event} eyebrow="Bilety" title={event.name} backHref={backHref} width="sm">
        <Card className="shadow-lg">
          <CardContent>
            <p className="text-muted-foreground">{unavailableReason}</p>
          </CardContent>
        </Card>
      </EventFormShell>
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
      <EventFormShell event={event} eyebrow="Bilety" title={event.name} backHref={backHref} width="sm">
        <Card className="shadow-lg">
          <CardHeader>
            <CardTitle>Bilet niedostępny</CardTitle>
          </CardHeader>
          <CardContent>
            <p className="text-muted-foreground">Wybrany typ biletu nie jest już dostępny.</p>
          </CardContent>
        </Card>
      </EventFormShell>
    );
  }

  // Bilet płatny: kto wystawi fakturę (organizator) — informacja przy „Chcę fakturę”.
  const invoiceIssuer = ticket.price > 0 ? await getInvoiceIssuerName(event.organization_id) : null;

  return (
    <EventFormShell
      event={event}
      eyebrow={ticket.price === 0 ? "Rejestracja · bilet bezpłatny" : "Kup bilet"}
      title={event.name}
      backHref={backHref}
    >
      <CheckoutForm
        eventId={event.id}
        slug={slug}
        ticket={ticket}
        requiredFields={parseRequiredFields(event.required_attendee_fields)}
        interestOptions={event.interest_options ?? DEFAULT_INTEREST_OPTIONS}
        invoiceIssuer={invoiceIssuer}
        gusLookupEnabled={ticket.price > 0 && isGusBirEnabled()}
      />
    </EventFormShell>
  );
}
