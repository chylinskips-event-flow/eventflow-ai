import Link from "next/link";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { getEventBySlugForRegistration } from "@/lib/events";
import { getCurrentAttendee } from "@/lib/attendee-session";
import { getOrigin } from "@/lib/request-origin";
import { buildEventInternalPath } from "@/lib/event-url";
import { getContactSections } from "@/lib/contact-requests";
import { SectionHero } from "@/components/participant/section-hero";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { IncomingRequestCard } from "./incoming-request-card";
import { ContactCard } from "./contact-card";
import { BellRing } from "lucide-react";
import { isEventOver } from "@/lib/event-report-core";
import { pluralizePl } from "@/lib/format";
import { OutgoingRequestCard } from "./outgoing-request-card";

export default async function ContactsPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const origin = getOrigin(await headers());
  const eventRoot = buildEventInternalPath(slug, "", origin) || "/";
  const attendee = await getCurrentAttendee(slug);

  if (!attendee) {
    redirect(eventRoot);
  }

  const event = await getEventBySlugForRegistration(slug);

  if (!event) {
    redirect(eventRoot);
  }

  // Jedno zapytanie na wszystkie trzy sekcje.
  const { incoming, contacts, outgoing } = await getContactSections(
    event.id,
    attendee.id,
  );

  const isEmpty =
    incoming.length === 0 && contacts.length === 0 && outgoing.length === 0;
  // Przypomnienia: kontakty bez znacznika „odezwano się” na górze listy.
  const sortedContacts = [...contacts].sort((a, b) => Number(Boolean(a.followedUpAt)) - Number(Boolean(b.followedUpAt)));
  const toFollowUp = contacts.filter((c) => !c.followedUpAt).length;
  const ended = isEventOver(event);

  return (
    <main className="mx-auto flex w-full max-w-2xl flex-col gap-6 p-4">
      <SectionHero
        eyebrow={event.name}
        backgroundSrc={event.banner_url}
        headline="Kontakty"
        subtitle="Prośby o kontakt i osoby, z którymi wymieniłeś się danymi."
        backHref={eventRoot}
      />

      {isEmpty ? (
        <Card>
          <CardContent className="flex flex-col items-center gap-4 py-8 text-center">
            <p className="text-sm text-muted-foreground">
              Nie masz jeszcze żadnych kontaktów. Przejrzyj listę uczestników
              i poproś kogoś o kontakt.
            </p>
            <Button asChild>
              <Link href={buildEventInternalPath(slug, "/attendees", origin)}>Przeglądaj uczestników</Link>
            </Button>
          </CardContent>
        </Card>
      ) : (
        <>
          {/* Kolejność sekcji: od "wymaga mojej akcji" do archiwum. */}
          {incoming.length > 0 && (
            <section className="flex flex-col gap-3">
              <h2 className="text-lg font-semibold">
                Oczekują na Twoją odpowiedź
              </h2>
              {incoming.map((request) => (
                <IncomingRequestCard
                  key={request.id}
                  slug={slug}
                  request={request}
                />
              ))}
            </section>
          )}

          {contacts.length > 0 && (
            <section className="flex flex-col gap-3">
              <h2 className="text-lg font-semibold">Twoje kontakty</h2>
              {toFollowUp > 0 && (
                <p className="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
                  <BellRing className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
                  <span>
                    {ended ? "Wydarzenie się zakończyło — " : ""}
                    {`${toFollowUp} ${pluralizePl(toFollowUp, ["kontakt czeka", "kontakty czekają", "kontaktów czeka"])} na Twoją wiadomość.`}{" "}
                    Napisz, póki rozmowa jest świeża, i oznacz kontakt jako zrobiony.
                  </span>
                </p>
              )}
              {sortedContacts.map((contact) => (
                <ContactCard key={contact.id} slug={slug} contact={contact} />
              ))}
            </section>
          )}

          {outgoing.length > 0 && (
            <section className="flex flex-col gap-3">
              <h2 className="text-lg font-semibold">Wysłane prośby</h2>
              {outgoing.map((request) => (
                <OutgoingRequestCard key={request.id} request={request} />
              ))}
            </section>
          )}
        </>
      )}
    </main>
  );
}
