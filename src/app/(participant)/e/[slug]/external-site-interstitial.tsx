import Link from "next/link";
import { ExternalLink } from "lucide-react";
import { EventFormShell } from "@/components/participant/event-form-shell";
import { Button } from "@/components/ui/button";

/**
 * Strona pośrednia „Strona wydarzenia jest u organizatora” — dla organizacji, których operator
 * jeszcze nie zatwierdził do bezpośredniego przekierowania. Adres docelowy jest widoczny
 * i wymaga kliknięcia, więc eventro.pl/e/… nie działa jak ukryte przekierowanie.
 */
export function ExternalSiteInterstitial({
  event,
  url,
  registerHref,
}: {
  event: {
    name: string;
    logo_url: string | null;
    starts_at: string | null;
    ends_at: string | null;
    timezone: string | null;
    location: string | null;
  };
  url: string;
  /** Formularz rejestracji w Eventro (wydarzenia bez biletów, z otwartą rejestracją). */
  registerHref: string | null;
}) {
  const host = new URL(url).host;
  return (
    <EventFormShell event={event} eyebrow="Strona wydarzenia" title={event.name} width="sm">
      <div className="flex flex-col gap-4">
        <p className="text-sm text-muted-foreground">
          Stronę tego wydarzenia prowadzi organizator pod adresem:
        </p>
        <p className="break-all text-lg font-semibold">{host}</p>
        <Button asChild size="lg" className="w-full">
          <a href={url} rel="noopener noreferrer nofollow">
            Przejdź na stronę wydarzenia
            <ExternalLink className="size-4" aria-hidden="true" />
          </a>
        </Button>
        {registerHref && (
          <Button asChild variant="outline" className="w-full">
            <Link href={registerHref}>Zarejestruj się w Eventro</Link>
          </Button>
        )}
      </div>
    </EventFormShell>
  );
}
