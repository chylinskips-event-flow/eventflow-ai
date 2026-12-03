import { headers } from "next/headers";
import Link from "next/link";
import { CheckCircle2, Clock } from "lucide-react";
import { getOrigin } from "@/lib/request-origin";
import { buildEventInternalPath } from "@/lib/event-url";
import { getEventBySlugForRegistration } from "@/lib/events";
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
          <Button asChild variant="default" className="w-full">
            <Link href={buildEventInternalPath(slug, "", origin) || "/"}>Wróć do strony wydarzenia</Link>
          </Button>
        </CardContent>
      </Card>
    </EventFormShell>
  );
}
