import type { Metadata } from "next";
import { headers } from "next/headers";
import Link from "next/link";
import { redirect } from "next/navigation";
import { getEventBySlugForRegistration } from "@/lib/events";
import { getCurrentAttendee } from "@/lib/attendee-session";
import { isAccessLinkAvailable, ACCESS_LINK_UNAVAILABLE_MESSAGE } from "@/lib/access-link-core";
import { getOrigin } from "@/lib/request-origin";
import { buildEventInternalPath } from "@/lib/event-url";
import { Card, CardContent } from "@/components/ui/card";
import { EventFormShell } from "@/components/participant/event-form-shell";
import { AccessLinkForm } from "./access-link-form";

export const metadata: Metadata = { title: "Wejdź ponownie", robots: { index: false } };

export default async function AccessLinkPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const origin = getOrigin(await headers());
  const eventRoot = buildEventInternalPath(slug, "", origin) || "/";

  // Błąd bazy w którymkolwiek odczycie rzuca TransientDbError → ekran błędu „Spróbuj ponownie”
  // (error.tsx). Celowo bez łapania: null oznaczałby tu „wysyłanie linków niedostępne”.
  const [event, attendee] = await Promise.all([
    getEventBySlugForRegistration(slug),
    getCurrentAttendee(slug),
  ]);
  // Na tym urządzeniu uczestnik jest już zalogowany — prosto do panelu.
  if (event && attendee) redirect(eventRoot);

  const available = isAccessLinkAvailable(event);

  return (
    <EventFormShell
      event={available ? event : null}
      eyebrow={available && event ? event.name : undefined}
      title="Wejdź ponownie"
      backHref={available ? eventRoot : undefined}
      width="sm"
    >
      <Card className="shadow-lg">
        <CardContent className="flex flex-col gap-4">
          {available ? (
            <>
              <p className="text-sm text-muted-foreground">
                Podaj adres e-mail użyty przy rejestracji, a wyślemy na niego link do Twojego panelu
                uczestnika. Hasło nie jest potrzebne.
              </p>
              <AccessLinkForm slug={slug} />
            </>
          ) : (
            <p className="text-muted-foreground">{ACCESS_LINK_UNAVAILABLE_MESSAGE}</p>
          )}
        </CardContent>
      </Card>
      {available && (
        <Link
          href={eventRoot}
          className="inline-flex min-h-11 items-center justify-center text-sm text-muted-foreground underline-offset-4 hover:underline"
        >
          Wróć do strony wydarzenia
        </Link>
      )}
    </EventFormShell>
  );
}
