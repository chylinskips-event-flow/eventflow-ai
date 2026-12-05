import type { Metadata } from "next";
import { headers } from "next/headers";
import {
  getEventBySlugForRegistration,
  getRegistrationUnavailableReason,
  DEFAULT_INTEREST_OPTIONS,
} from "@/lib/events";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { EventFormShell } from "@/components/participant/event-form-shell";
import { buildEventInternalPath } from "@/lib/event-url";
import { RegisterForm } from "./register-form";
import { parseRequiredFields } from "@/lib/attendee-fields";
import { eventUsesTickets, TICKETS_ONLY_MESSAGE } from "@/lib/tickets";
import { getOrigin } from "@/lib/request-origin";
import { ReturnAccessLink } from "../return-access-link";
import { isDraftEvent, NEUTRAL_EVENT_METADATA, NEUTRAL_EVENT_TITLE } from "@/lib/event-metadata";

// Szkic: neutralny tytuł i noindex (bez nazwy wydarzenia).
export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const { slug } = await params;
  const event = await getEventBySlugForRegistration(slug);
  if (!event) return {};
  return isDraftEvent(event) ? NEUTRAL_EVENT_METADATA : { title: `Rejestracja — ${event.name}` };
}

export default async function RegisterPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const origin = getOrigin(await headers());
  const event = await getEventBySlugForRegistration(slug);

  if (!event) {
    return (
      <main className="flex min-h-screen flex-col items-center justify-center p-4">
        <Card className="w-full max-w-sm">
          <CardHeader>
            <CardTitle>Wydarzenie nie zostało znalezione</CardTitle>
          </CardHeader>
        </Card>
      </main>
    );
  }

  const unavailableReason =
    getRegistrationUnavailableReason(event) ??
    ((await eventUsesTickets(event.id)) ? TICKETS_ONLY_MESSAGE : null);

  const isPublic = event.status === "published" || event.status === "live";
  const backHref = isPublic ? buildEventInternalPath(slug, "", origin) || "/" : undefined;

  if (unavailableReason) {
    const draft = isDraftEvent(event);
    return (
      <EventFormShell
        event={draft ? null : event}
        eyebrow={draft ? undefined : "Rejestracja"}
        title={draft ? NEUTRAL_EVENT_TITLE : event.name}
        backHref={backHref}
        width="sm"
      >
        <Card className="shadow-lg">
          <CardContent className="flex flex-col gap-2">
            <p className="text-muted-foreground">{unavailableReason}</p>
            {isPublic && <ReturnAccessLink slug={slug} origin={origin} className="w-fit justify-start" />}
          </CardContent>
        </Card>
      </EventFormShell>
    );
  }

  return (
    <EventFormShell event={event} eyebrow="Rejestracja" title={event.name} backHref={backHref}>
      <RegisterForm
        event={{
          id: event.id,
          slug: event.slug,
          name: event.name,
          requiredFields: parseRequiredFields(event.required_attendee_fields),
        }}
        interestOptions={event.interest_options ?? DEFAULT_INTEREST_OPTIONS}
      />
      <ReturnAccessLink slug={slug} origin={origin} />
    </EventFormShell>
  );
}
