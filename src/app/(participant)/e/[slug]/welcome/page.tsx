import { headers } from "next/headers";
import Link from "next/link";
import { CheckCircle2, Clock } from "lucide-react";
import { getOrigin } from "@/lib/request-origin";
import { buildEventInternalPath } from "@/lib/event-url";
import { getEventBySlugForRegistration } from "@/lib/events";
import { getEventTerms, PENDING_NO_FEE_NOTE, termsReminder } from "@/lib/no-show-core";
import { eventUsesTickets } from "@/lib/tickets";
import { getTemplate, applyVariables, templateToPlainText } from "@/lib/message-templates";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { EventFormShell } from "@/components/participant/event-form-shell";

export default async function WelcomePage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ name?: string; status?: string }>;
}) {
  const { slug } = await params;
  const { name, status } = await searchParams;
  const origin = getOrigin(await headers());
  const event = await getEventBySlugForRegistration(slug);

  const eventName = event ? event.name : "tym wydarzeniu";
  // Po zamówieniu biletu (kasa też tu kieruje) nie ma opłaty za nieobecność, więc i przypomnienia.
  const eventTerms = event ? getEventTerms(event) : null;
  const terms = event && eventTerms && !(await eventUsesTickets(event.id)) ? eventTerms : null;
  const isPending = status === "pending";

  const templateType = isPending ? "welcome_pending" : "welcome_approved";
  const template = await getTemplate(event?.id ?? "", templateType);
  const rawBody = templateToPlainText(
    applyVariables(template.body, {
      imię: name ?? "",
      nazwa_eventu: eventName,
    }),
  );
  // Bez imienia szablon „{imię}, cieszymy się…” zaczynałby się od przecinka.
  const trimmed = name ? rawBody : rawBody.replace(/^[\s,!.]+/, "");
  const body = trimmed.charAt(0).toUpperCase() + trimmed.slice(1);

  return (
    <EventFormShell
      event={event}
      eyebrow="Rejestracja"
      title={eventName === "tym wydarzeniu" ? "Rejestracja" : eventName}
      width="sm"
    >
      <Card className="shadow-lg">
        <CardHeader className="justify-items-center space-y-3 text-center">
          <div className="flex items-center justify-center gap-2">
            {isPending ? (
              <Clock className="size-7 text-amber-700" />
            ) : (
              <CheckCircle2 className="size-7 text-primary" />
            )}
            <CardTitle className="text-2xl font-semibold text-primary">
              {isPending ? "Zgłoszenie przyjęte!" : "Zarejestrowano!"}
            </CardTitle>
          </div>
          {isPending && (
            <Badge
              variant="outline"
              className="border-amber-200 bg-amber-50 text-amber-700"
            >
              <Clock className="size-3" />
              Oczekuje na zatwierdzenie
            </Badge>
          )}
        </CardHeader>
        <CardContent className="space-y-6 text-center">
          <p className="whitespace-pre-line text-base leading-relaxed text-foreground">{body}</p>
          {terms && (
            <div className="space-y-1 rounded-lg border bg-muted/50 p-3 text-left text-sm">
              <p className="font-medium">{termsReminder(terms)}</p>
              {/* Oczekujący nie mają jeszcze sesji — odwołują przez link z maila. */}
              {isPending ? (
                <p className="text-muted-foreground">
                  {PENDING_NO_FEE_NOTE} Rezerwację odwołasz przez link w e-mailu, który właśnie wysłaliśmy na podany adres.
                </p>
              ) : (
                <p className="text-muted-foreground">
                  Rezerwację odwołasz przez link w e-mailu z biletem albo na stronie{" "}
                  <Link
                    href={buildEventInternalPath(slug, "/odwolaj", origin)}
                    className="font-medium text-primary underline underline-offset-4"
                  >
                    Odwołaj rezerwację
                  </Link>
                  .
                </p>
              )}
            </div>
          )}
          <Button asChild variant="default" className="w-full">
            <Link href={buildEventInternalPath(slug, "", origin) || "/"}>Wróć do strony wydarzenia</Link>
          </Button>
        </CardContent>
      </Card>
    </EventFormShell>
  );
}
