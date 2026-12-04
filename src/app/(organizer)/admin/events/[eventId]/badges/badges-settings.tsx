"use client";

import Link from "next/link";
import { Building2, Image as ImageIcon, Palette, QrCode, ScanLine, UserRound } from "lucide-react";
import { FormCard } from "@/components/admin-section";
import { UpgradeNotice } from "@/components/upgrade-notice";
import { BadgePreview } from "./badge-preview";
import { BadgeBgUpload } from "./badge-bg-upload";
import { BadgesButton } from "./badges-button";
import { BadgeAvatarSetting } from "./badge-avatar-setting";
import { parseBadgeAvatar, type BadgeAvatar } from "@/lib/attendee-fields";
import { useState } from "react";

/** Ustawienia → Identyfikatory: podgląd A6, co trafia na identyfikator, własne tło, pobieranie PDF, etykiety. */
export function BadgesSettings({
  eventId,
  eventName,
  logoUrl,
  primaryColor,
  badgeBgUrl,
  badgeAvatar,
  lockedMessage,
}: {
  badgeAvatar?: string | null;
  eventId: string;
  eventName: string;
  logoUrl: string | null;
  primaryColor: string | null;
  badgeBgUrl: string | null;
  /** Komunikat „dostępne w planie X” — identyfikatory spoza planu. */
  lockedMessage: string | null;
}) {
  const [avatar, setAvatar] = useState<BadgeAvatar>(parseBadgeAvatar(badgeAvatar));
  const contents = [
    {
      icon: Palette,
      text: badgeBgUrl
        ? logoUrl
          ? "Logo na ciemnym pasku u góry — nazwa wydarzenia jest w Twojej grafice tła"
          : "Bez nagłówka — nazwa wydarzenia jest w Twojej grafice tła (dodaj logo, by pojawiło się u góry)"
        : logoUrl
          ? "Nagłówek w kolorze akcentu z logo i nazwą wydarzenia"
          : "Nagłówek w kolorze akcentu z nazwą wydarzenia",
    },
    {
      icon: UserRound,
      text:
        avatar === "zdjecie_lub_inicjaly"
          ? "Zdjęcie uczestnika albo jego inicjały, imię i nazwisko"
          : avatar === "zdjecie"
            ? "Zdjęcie uczestnika (jeśli je dodał), imię i nazwisko"
            : "Imię i nazwisko (bez zdjęcia i inicjałów)",
    },
    { icon: Building2, text: "Firma i stanowisko, jeśli je podał" },
    { icon: QrCode, text: "Kod QR do wymiany kontaktów (zawsze na białym polu)" },
  ];

  return (
    <div className="grid items-start gap-4 sm:grid-cols-[13rem_minmax(0,1fr)]">
      <div className="flex justify-center rounded-2xl border bg-muted/40 p-4 sm:sticky sm:top-20">
        <BadgePreview
          eventName={eventName}
          logoUrl={logoUrl}
          primaryColor={primaryColor}
          badgeBgUrl={badgeBgUrl}
          avatar={avatar}
          className="w-44"
        />
      </div>

      <div className="flex min-w-0 flex-col gap-4">
        <FormCard title="Co jest na identyfikatorze">
          <ul className="flex flex-col gap-2 text-sm">
            {contents.map(({ icon: Icon, text }) => (
              <li key={text} className="flex items-start gap-2.5">
                <span className="flex size-7 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
                  <Icon className="size-3.5" aria-hidden="true" />
                </span>
                <span className="pt-1">{text}</span>
              </li>
            ))}
          </ul>
          <p className="text-xs text-muted-foreground">
            Logo i kolor akcentu ustawiasz w zakładce{" "}
            {/* Pełne przejście — zakładka czytana z ?tab= przy wejściu na stronę. */}
            <a
              href={`/admin/events/${eventId}/settings?tab=branding`}
              className="font-medium text-foreground underline underline-offset-4"
            >
              Branding
            </a>
            .
          </p>
        </FormCard>

        {lockedMessage ? (
          <UpgradeNotice message={lockedMessage} />
        ) : (
          <>
            <FormCard title="Zdjęcie na identyfikatorze">
              <BadgeAvatarSetting eventId={eventId} value={avatar} onChange={setAvatar} />
            </FormCard>

            <FormCard title="Tło identyfikatora">
              <p className="flex items-start gap-2 text-sm text-muted-foreground">
                <ImageIcon className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
                <span>
                  {badgeBgUrl
                    ? "Identyfikatory mają Twoje tło. Nazwa wydarzenia jest ukryta — zakładamy, że jest w grafice."
                    : "Własna grafika zastąpi pasek w kolorze akcentu. Nazwa wydarzenia zniknie z nagłówka (zakładamy, że jest w grafice), a logo zostanie."}
                </span>
              </p>
              <BadgeBgUpload eventId={eventId} badgeBgUrl={badgeBgUrl} />
            </FormCard>

            <FormCard title="Pobierz do druku">
              <p className="text-sm text-muted-foreground">
                Jeden plik PDF, jeden identyfikator na stronę A6. Wybierz, kogo ma objąć.
              </p>
              <BadgesButton eventId={eventId} />
            </FormCard>
          </>
        )}

        <p className="flex items-start gap-3 rounded-2xl border border-dashed bg-card p-4 text-sm text-muted-foreground">
          <ScanLine className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden="true" />
          <span>
            Pojedyncze etykiety z imieniem (Niimbot B1 przez Bluetooth albo dowolna drukarka etykiet: Brother QL, Dymo, Zebra) drukujesz przy wejściu w{" "}
            <Link
              href={`/admin/events/${eventId}/reception`}
              className="font-medium text-foreground underline underline-offset-4"
            >
              Recepcji
            </Link>
            .
          </span>
        </p>
      </div>
    </div>
  );
}
