import { headers } from "next/headers";
import Link from "next/link";
import { Clock, LinkIcon, ShieldX, WifiOff, type LucideIcon } from "lucide-react";
import { getOrigin } from "@/lib/request-origin";
import { buildEventInternalPath } from "@/lib/event-url";
import { getEventBySlugForRegistration, type Event } from "@/lib/events";
import { ACCESS_TOKEN_PATTERN } from "@/lib/access-link-core";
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
  invalid: {
    title: "Link jest nieprawidłowy",
    message: "Nie znaleźliśmy takiej rejestracji dla tego wydarzenia.",
    icon: LinkIcon,
    tone: "bg-primary/10 text-primary",
  },
  // Chwilowa awaria bazy przy sprawdzaniu linku — link może być dobry, więc bez „Zarejestruj się”
  // (to prowadziło do podwójnych rejestracji), tylko „Spróbuj ponownie” z tym samym linkiem.
  unavailable: {
    title: "Chwilowy problem z połączeniem",
    message: "Nie udało się sprawdzić linku. Spróbuj ponownie za chwilę.",
    icon: WifiOff,
    tone: "bg-amber-100 text-amber-700 dark:bg-amber-900/40 dark:text-amber-300",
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
  searchParams: Promise<{ reason?: string; retry?: string }>;
}) {
  const { slug } = await params;
  const { reason, retry } = await searchParams;
  const origin = getOrigin(await headers());
  const event = await getEventForStatusPage(slug);
  // Ponowienie tylko dla tokenu o poprawnym kształcie (bez dowolnego tekstu z adresu w linku).
  const retryHref =
    reason === "unavailable" && typeof retry === "string" && ACCESS_TOKEN_PATTERN.test(retry)
      ? buildEventInternalPath(slug, `/a/${encodeURIComponent(retry)}`, origin)
      : null;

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
            {retryHref && (
              <Button asChild>
                {/* Zwykły <a>: link wejściowy to trasa (route.ts), bez prefetchu, który by go „zużył”. */}
                <a href={retryHref}>Spróbuj ponownie</a>
              </Button>
            )}
            {reason === "invalid" && (
              <Button asChild>
                <Link href={buildEventInternalPath(slug, "/register", origin)}>Zarejestruj się</Link>
              </Button>
            )}
            {event && (
              <Button asChild variant={reason === "invalid" || retryHref ? "outline" : "default"}>
                <Link href={eventRoot}>Strona wydarzenia</Link>
              </Button>
            )}
          </div>
          {isInvalid && reason === "invalid" && <ReturnAccessLink slug={slug} origin={origin} />}
        </CardContent>
      </Card>
    </EventFormShell>
  );
}
