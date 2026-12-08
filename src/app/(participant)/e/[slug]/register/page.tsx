import type { Metadata } from "next";
import { headers } from "next/headers";
import {
  getEventBySlugForRegistration,
  getRegistrationUnavailableReason,
  DEFAULT_INTEREST_OPTIONS,
} from "@/lib/events";
import { Calendar } from "lucide-react";
import { formatDate } from "@/lib/format";
import { Badge } from "@/components/ui/badge";
import { EventLogo } from "../event-logo";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { RegisterForm } from "./register-form";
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

  if (unavailableReason) {
    return (
      <main className="flex min-h-screen flex-col items-center justify-center p-4">
        <Card className="w-full max-w-sm">
          <CardHeader>
            <CardTitle>{isDraftEvent(event) ? NEUTRAL_EVENT_TITLE : event.name}</CardTitle>
          </CardHeader>
          <CardContent>
            <p className="text-muted-foreground">{unavailableReason}</p>
            {(event.status === "published" || event.status === "live") && (
              <ReturnAccessLink slug={slug} origin={origin} className="mt-2" />
            )}
          </CardContent>
        </Card>
      </main>
    );
  }

  return (
    <main className="flex min-h-screen flex-col items-center justify-center gap-4 p-4">
      <div className="flex w-full max-w-2xl flex-col gap-2">
        <EventLogo event={event} className="mb-2 object-left" />
        <Badge variant="secondary" className="w-fit">
          REJESTRACJA
        </Badge>
        <h1 className="text-2xl font-semibold">{event.name}</h1>
        {event.starts_at && (
          <p className="flex items-center gap-1.5 text-sm text-muted-foreground">
            <Calendar className="size-4 shrink-0" />
            {formatDate(event.starts_at, event.timezone)}
          </p>
        )}
        <p className="text-sm text-muted-foreground">
          Zarejestruj się, aby wziąć udział w wydarzeniu.
        </p>
        <ReturnAccessLink slug={slug} origin={origin} className="w-fit justify-start" />
      </div>
      <RegisterForm
        event={event}
        interestOptions={event.interest_options ?? DEFAULT_INTEREST_OPTIONS}
      />
    </main>
  );
}
