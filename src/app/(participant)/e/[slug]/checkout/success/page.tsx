import { headers } from "next/headers";
import Link from "next/link";
import { CheckCircle2, Mail, QrCode } from "lucide-react";
import { getOrigin } from "@/lib/request-origin";
import { buildEventInternalPath } from "@/lib/event-url";
import { getEventBySlugForRegistration } from "@/lib/events";
import { Button } from "@/components/ui/button";
import { EventFormShell } from "@/components/participant/event-form-shell";
import { CheckoutResultCard } from "../result-card";

export default async function CheckoutSuccessPage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ name?: string }>;
}) {
  const { slug } = await params;
  const { name } = await searchParams;
  const origin = getOrigin(await headers());
  const event = await getEventBySlugForRegistration(slug);
  const firstName = name ? decodeURIComponent(name) : null;

  return (
    <EventFormShell event={event} eyebrow="Bilet" title={event?.name ?? "Wydarzenie"} width="sm">
      <CheckoutResultCard
        icon={CheckCircle2}
        tone="success"
        title={firstName ? `Gotowe, ${firstName}!` : "Rejestracja zakończona!"}
        actions={
          <Button asChild size="lg">
            <Link href={buildEventInternalPath(slug, "", origin) || "/"}>Przejdź do strony wydarzenia</Link>
          </Button>
        }
      >
        <p className="text-muted-foreground">
          Twój bilet jest gotowy. Wyślemy potwierdzenie na podany adres email.
        </p>
      </CheckoutResultCard>

      <section className="flex flex-col gap-3 rounded-2xl border bg-card p-5 text-sm">
        <h3 className="font-semibold">Co dalej?</h3>
        <ol className="flex flex-col gap-3">
          <li className="flex items-start gap-3">
            <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
              <Mail className="size-4" aria-hidden="true" />
            </span>
            <p className="pt-1.5 text-muted-foreground">
              Sprawdź skrzynkę e-mail — znajdziesz tam bilet z kodem QR.
            </p>
          </li>
          <li className="flex items-start gap-3">
            <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
              <QrCode className="size-4" aria-hidden="true" />
            </span>
            <p className="pt-1.5 text-muted-foreground">Kod QR będzie potrzebny przy wejściu na wydarzenie.</p>
          </li>
        </ol>
      </section>
    </EventFormShell>
  );
}
