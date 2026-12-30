import { headers } from "next/headers";
import Link from "next/link";
import { CalendarX2, Clock, LinkIcon, ShieldX, type LucideIcon } from "lucide-react";
import { getOrigin } from "@/lib/request-origin";
import { buildEventInternalPath } from "@/lib/event-url";
import { getEventBySlugForRegistration, type Event } from "@/lib/events";
import { getFormUnavailableReason } from "@/lib/register-form-event";
import { isTransientDbError } from "@/lib/db-errors";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { EventFormShell } from "@/components/participant/event-form-shell";
import { ReturnAccessLink } from "../../return-access-link";

const CONTENT: Record<string, { title: string; message: string; icon: LucideIcon; tone: string }> = {
  pending: {
    title: "Rejestracja w trakcie weryfikacji",
    message:
      "Twoja rejestracja wciąż oczekuje na zatwierdzenie przez organizatora.",
    icon: Clock,
    tone: "bg-amber-100 text-amber-700 dark:bg-amber-900/40 dark:text-amber-300",
  },
  rejected: {
    title: "Brak dostępu",
    message: "Rejestracja na to wydarzenie nie została zatwierdzona.",
    icon: ShieldX,
    tone: "bg-destructive/10 text-destructive",
  },
  // Osoba sama odwołała rezerwację (nie mylić z odrzuceniem przez organizatora).
  cancelled: {
    title: "Udział odwołany",
    message: "Ta rezerwacja została odwołana. Bilet i kod QR już nie działają.",
    icon: CalendarX2,
    tone: "bg-muted text-muted-foreground",
  },
  invalid: {
    title: "Link jest nieprawidłowy",
    message: "Nie znaleźliśmy takiej rejestracji dla tego wydarzenia.",
    icon: LinkIcon,
    tone: "bg-primary/10 text-primary",
  },
};

/** Dane wydarzenia tylko do ozdoby strony — awaria bazy nie może ukryć komunikatu o statusie. */
async function getEventForStatusPage(slug: string): Promise<Event | null> {
  try {
    return await getEventBySlugForRegistration(slug);
  } catch (error) {
    if (!isTransientDbError(error)) throw error;
    return null;
  }
}

export default async function AttendeeAccessStatusPage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ reason?: string }>;
}) {
  const { slug } = await params;
  const { reason } = await searchParams;
  const origin = getOrigin(await headers());
  const event = await getEventForStatusPage(slug);

  const content = CONTENT[reason ?? ""] ?? CONTENT.invalid;
  const Icon = content.icon;
  const isInvalid = !CONTENT[reason ?? ""] || reason === "invalid";
  const eventRoot = buildEventInternalPath(slug, "", origin) || "/";

  return (
    <EventFormShell event={event} eyebrow="Dostęp do wydarzenia" title={event?.name ?? "Wydarzenie"} width="sm">
      <Card className="shadow-lg">
        <CardContent className="flex flex-col items-center gap-4 py-8 text-center">
          <span className={cn("flex size-14 items-center justify-center rounded-2xl", content.tone)}>
            <Icon className="size-7" aria-hidden="true" />
          </span>
          <div className="flex flex-col gap-1">
            <h2 className="text-xl font-semibold">{content.title}</h2>
            <p className="text-muted-foreground">{content.message}</p>
          </div>
          {reason === "pending" && (
            <p className="text-sm text-muted-foreground">
              Gdy organizator zatwierdzi zgłoszenie, dostaniesz maila z linkiem wejściowym.
            </p>
          )}
          <div className="flex w-full flex-col gap-2">
            {reason === "invalid" && (
              <Button asChild>
                <Link href={buildEventInternalPath(slug, "/register", origin)}>Zarejestruj się</Link>
              </Button>
            )}
            {event && (
              <Button asChild variant={reason === "invalid" ? "outline" : "default"}>
                <Link href={eventRoot}>Strona wydarzenia</Link>
              </Button>
            )}
            {reason === "cancelled" && event && !getFormUnavailableReason(event) && (
              <Button asChild variant="outline">
                <Link href={buildEventInternalPath(slug, "/register", origin)}>Zapisz się ponownie</Link>
              </Button>
            )}
          </div>
          {isInvalid && reason === "invalid" && <ReturnAccessLink slug={slug} origin={origin} />}
        </CardContent>
      </Card>
    </EventFormShell>
  );
}
