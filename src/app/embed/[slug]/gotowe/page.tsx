import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { headers } from "next/headers";
import { CheckCircle2, Clock, ExternalLink } from "lucide-react";
import { getEventBySlugForRegistration } from "@/lib/events";
import { getEventThemeStyle } from "@/lib/event-theme";
import { buildEventApexUrl } from "@/lib/event-url";
import { getOrigin } from "@/lib/request-origin";
import { getEventTerms, PENDING_NO_FEE_NOTE, termsReminder } from "@/lib/no-show-core";
import { EmbedFrame } from "../embed-frame";

export const metadata: Metadata = { title: "Rejestracja przyjęta", robots: { index: false, follow: false } };

/** Podziękowanie po rejestracji w osadzonym formularzu (zostaje w ramce na stronie organizatora). */
export default async function EmbedThanksPage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ name?: string; status?: string }>;
}) {
  const [{ slug }, { name, status }, origin] = await Promise.all([params, searchParams, headers().then(getOrigin)]);
  const event = await getEventBySlugForRegistration(slug);
  if (!event) notFound();
  const pending = status === "pending";
  const firstName = typeof name === "string" ? name.slice(0, 80) : "";
  const terms = getEventTerms(event);
  const Icon = pending ? Clock : CheckCircle2;

  return (
    <div style={getEventThemeStyle(event.primary_color)} className="bg-transparent p-1">
      <EmbedFrame slug={event.slug} page="welcome">
        <section role="status" className="mx-auto flex w-full max-w-2xl flex-col gap-3 rounded-2xl border bg-card p-6 shadow-sm">
          <span className="flex size-11 items-center justify-center rounded-xl bg-primary/10 text-primary">
            <Icon className="size-6" aria-hidden="true" />
          </span>
          <h1 className="text-xl font-semibold">
            {pending ? "Zgłoszenie przyjęte" : firstName ? `Gotowe, ${firstName}!` : "Rejestracja zakończona"}
          </h1>
          <p className="text-sm text-muted-foreground">
            {pending
              ? `Organizator wydarzenia ${event.name} sprawdzi zgłoszenie. Po akceptacji wyślemy e-mail z biletem i kodem QR.`
              : `Jesteś zapisany(-a) na wydarzenie ${event.name}. Na podany adres wysłaliśmy e-mail z biletem i kodem QR.`}
          </p>
          {terms && (
            <div className="rounded-lg border bg-muted/50 p-3 text-sm">
              <p className="font-medium">{termsReminder(terms)}</p>
              <p className="mt-1 text-muted-foreground">
                {pending && `${PENDING_NO_FEE_NOTE} `}
                Rezerwację odwołasz przez link w e-mailu, który właśnie wysłaliśmy na podany adres.
              </p>
            </div>
          )}
          <a
            href={`${buildEventApexUrl(event.slug, origin)}`}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex w-fit items-center gap-1 text-sm font-medium text-primary underline-offset-4 hover:underline"
          >
            Strona wydarzenia
            <ExternalLink className="size-3.5" aria-hidden="true" />
          </a>
        </section>
      </EmbedFrame>
    </div>
  );
}
