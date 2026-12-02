import Link from "next/link";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { getEventBySlugForRegistration } from "@/lib/events";
import { getCurrentAttendee } from "@/lib/attendee-session";
import { getOrigin } from "@/lib/request-origin";
import { buildEventInternalPath } from "@/lib/event-url";
import { getAttendeeByContactCode } from "@/lib/contact-requests";
import { Building2, Contact, LockKeyhole, QrCode, UserX } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { SectionHero } from "@/components/participant/section-hero";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { ConnectButton } from "./connect-button";

function Notice({
  href,
  message,
  hint,
  cta,
  icon: Icon = Contact,
}: {
  href: string;
  message: string;
  hint?: string;
  cta?: string;
  icon?: LucideIcon;
}) {
  return (
    <main className="mx-auto flex w-full max-w-2xl flex-col gap-6 p-4">
      <Card>
        <CardContent className="flex flex-col items-center gap-4 py-10 text-center">
          <span className="flex size-14 items-center justify-center rounded-2xl bg-primary/10 text-primary">
            <Icon className="size-7" aria-hidden="true" />
          </span>
          <div className="flex flex-col gap-1">
            <p className="font-medium">{message}</p>
            {hint && <p className="max-w-sm text-sm text-muted-foreground">{hint}</p>}
          </div>
          <Button asChild>
            <Link href={href}>{cta ?? "Wróć do wydarzenia"}</Link>
          </Button>
        </CardContent>
      </Card>
    </main>
  );
}

export default async function ConnectPage({
  params,
}: {
  params: Promise<{ slug: string; code: string }>;
}) {
  const { slug, code } = await params;
  const origin = getOrigin(await headers());
  const eventRoot = buildEventInternalPath(slug, "", origin) || "/";

  const event = await getEventBySlugForRegistration(slug);
  if (!event) {
    redirect(eventRoot);
  }

  const scanner = await getCurrentAttendee(slug);
  if (!scanner) {
    return (
      <Notice
        href={eventRoot}
        message="Aby nawiązać kontakt, wejdź najpierw przez swój link wejściowy."
        hint="Link jest w mailu potwierdzającym rejestrację."
        cta="Przejdź do wydarzenia"
        icon={LockKeyhole}
      />
    );
  }

  const owner = await getAttendeeByContactCode(code, scanner.event_id);
  if (!owner) {
    return (
      <Notice
        href={eventRoot}
        message="Nieprawidłowy kod."
        hint="Ten kod nie należy do żadnego uczestnika tego wydarzenia."
        icon={UserX}
      />
    );
  }

  if (owner.id === scanner.id) {
    return (
      <Notice
        href={eventRoot}
        message="To Twój kod."
        hint="Pokaż go innym uczestnikom — po zeskanowaniu trafisz do ich kontaktów."
        icon={QrCode}
      />
    );
  }

  const fullName = [owner.first_name, owner.last_name].filter(Boolean).join(" ");
  const initials = [owner.first_name?.[0], owner.last_name?.[0]]
    .filter(Boolean)
    .join("");

  return (
    <main className="mx-auto flex w-full max-w-2xl flex-col gap-5 p-4">
      <SectionHero
        eyebrow={event.name}
        backgroundSrc={event.banner_url}
        headline="Nawiąż kontakt"
        subtitle="Zeskanowany kod należy do uczestnika wydarzenia. Po potwierdzeniu trafi do Twoich kontaktów."
        backHref={eventRoot}
      />
      <Card>
        <CardContent className="flex flex-col items-center gap-5 py-8 text-center">
          <Avatar className="size-24 ring-4 ring-primary/15">
            {owner.avatar_url && <AvatarImage src={owner.avatar_url} alt={fullName} className="object-cover" />}
            <AvatarFallback className="bg-primary/10 text-2xl font-semibold text-primary">
              {initials || "?"}
            </AvatarFallback>
          </Avatar>
          <div className="flex flex-col items-center gap-1">
            <span className="text-xl font-semibold">{fullName || "Uczestnik"}</span>
            {owner.job_title && <span className="text-sm text-muted-foreground">{owner.job_title}</span>}
            {owner.company && (
              <span className="inline-flex items-center gap-1 text-sm text-muted-foreground">
                <Building2 className="size-3.5" aria-hidden="true" />
                {owner.company}
              </span>
            )}
          </div>
          {/* Email świadomie NIE tutaj — ujawnia się dopiero po nawiązaniu, na
              /contacts. Ta strona pokazuje tylko kto to. */}
          <div className="w-full max-w-xs">
            <ConnectButton slug={slug} code={code} />
          </div>
          <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
            <LockKeyhole className="size-3.5" aria-hidden="true" />
            Dane kontaktowe zobaczysz dopiero po nawiązaniu kontaktu.
          </p>
        </CardContent>
      </Card>
    </main>
  );
}
