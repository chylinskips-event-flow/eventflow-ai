import type { Metadata } from "next";
import { headers } from "next/headers";
import Link from "next/link";
import { notFound } from "next/navigation";
import { CalendarX2, CheckCircle2 } from "lucide-react";
import { getCancellationAttendee } from "@/lib/cancel-session";
import { CANCELLED_PARAM } from "@/lib/cancel-link";
import { buildEventInternalPath } from "@/lib/event-url";
import { getEventBySlugForRegistration } from "@/lib/events";
import { acceptedNotice, cancellationOutcome, cancelledSummary } from "@/lib/no-show-core";
import { getFormUnavailableReason } from "@/lib/register-form-event";
import { getCancellationAccess } from "@/lib/registration-terms";
import { getOrigin } from "@/lib/request-origin";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { EventFormShell } from "@/components/participant/event-form-shell";
import { ReturnAccessLink } from "../return-access-link";
import { CancelForm } from "./cancel-form";
import { CANCEL_UNKNOWN_MESSAGE, notOfferedMessage } from "./messages";

export const metadata: Metadata = { title: "Odwołaj rezerwację", robots: { index: false } };

/**
 * Odwołanie rezerwacji przez uczestnika (link z maila albo z panelu). Wyświetlenie strony niczego nie
 * zmienia — odwołuje dopiero wysłanie formularza. Błąd bazy → ekran „Spróbuj ponownie” (error.tsx).
 */
export default async function CancelRegistrationPage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const [{ slug }, query] = await Promise.all([params, searchParams]);
  const origin = getOrigin(await headers());
  const event = await getEventBySlugForRegistration(slug);
  if (!event) notFound();

  const eventRoot = buildEventInternalPath(slug, "", origin) || "/";
  const attendee = await getCancellationAttendee(event, { justCancelled: query[CANCELLED_PARAM] === "1" });
  // Strona zna uczestnika, więc nazwa wydarzenia nie jest dla niego tajemnicą; obcy nie zobaczy nazwy szkicu.
  const isPublic = event.status !== "draft";

  let title = "Odwołaj rezerwację";
  let content: React.ReactNode;

  if (!attendee) {
    content = (
      <>
        <p className="text-sm text-muted-foreground">{CANCEL_UNKNOWN_MESSAGE}</p>
        <ReturnAccessLink slug={slug} origin={origin} />
      </>
    );
  } else {
    const access = await getCancellationAccess(event, attendee);
    const name = [attendee.first_name, attendee.last_name].filter(Boolean).join(" ");

    if (access.offered) {
      const notice = acceptedNotice(access.terms);
      content = (
        <>
          <p>
            Rezerwacja{name && <> dla: <strong>{name}</strong></>} na wydarzenie <strong>{event.name}</strong>.
          </p>
          {notice && (
            <section aria-labelledby="cancel-terms-title" className="flex flex-col gap-1 text-sm">
              <h2 id="cancel-terms-title" className="font-semibold">
                Warunki zaakceptowane przy zapisie
              </h2>
              <p className="text-muted-foreground">{notice}</p>
            </section>
          )}
          <CancelForm
            slug={slug}
            registrationId={attendee.id}
            outcome={cancellationOutcome(access.terms, event.timezone, new Date(), attendee.status === "pending", event)}
            backHref={attendee.status === "approved" ? eventRoot : null}
          />
        </>
      );
    } else if (attendee.status === "rejected" && attendee.cancelled_at) {
      title = "Udział odwołany";
      content = (
        <div className="flex flex-col items-center gap-4 text-center">
          <CheckCircle2 className="size-10 text-primary" aria-hidden="true" />
          <p role="status">{cancelledSummary(access.terms?.lateCancel === true, access.terms, attendee.cancelled_at)}</p>
          <p className="text-sm text-muted-foreground">
            Bilet i kod QR na wydarzenie {event.name} przestały działać. Potwierdzenie wysyłamy mailem.
          </p>
          <div className="flex w-full flex-col gap-2">
            <Button asChild className="min-h-11 w-full">
              <Link href={eventRoot}>Strona wydarzenia</Link>
            </Button>
            {!getFormUnavailableReason(event) && (
              <Button asChild variant="outline" className="min-h-11 w-full">
                <Link href={buildEventInternalPath(slug, "/register", origin)}>Zapisz się ponownie</Link>
              </Button>
            )}
          </div>
        </div>
      );
    } else {
      content = (
        <div className="flex flex-col items-center gap-4 text-center">
          <CalendarX2 className="size-10 text-muted-foreground" aria-hidden="true" />
          <p>{notOfferedMessage(access.reason)}</p>
          <Button asChild variant="outline" className="min-h-11 w-full">
            <Link href={eventRoot}>Strona wydarzenia</Link>
          </Button>
        </div>
      );
    }
  }

  const showEvent = isPublic || attendee !== null;
  return (
    <EventFormShell
      event={showEvent ? event : null}
      eyebrow={showEvent ? event.name : undefined}
      title={title}
      backHref={showEvent ? eventRoot : undefined}
      width="sm"
    >
      <Card className="shadow-lg">
        <CardContent className="flex flex-col gap-4">{content}</CardContent>
      </Card>
    </EventFormShell>
  );
}
