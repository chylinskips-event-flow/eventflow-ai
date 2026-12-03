import { notFound } from "next/navigation";
import { headers } from "next/headers";
import Link from "next/link";
import { ArrowLeft, MapPin } from "lucide-react";
import QRCode from "qrcode";
import { getOwnEvent } from "@/lib/events";
import { getPartnerById } from "@/lib/partners";
import { partnerTierLabel } from "@/lib/partner-options";
import { getOrigin } from "@/lib/request-origin";
import { getEventThemeStyle } from "@/lib/event-theme";
import { Button } from "@/components/ui/button";
import { PrintButton } from "./print-button";

function initials(name: string) {
  return (
    name
      .split(/\s+/)
      .filter((w) => /\p{L}/u.test(w[0] ?? ""))
      .slice(0, 2)
      .map((w) => w[0]!.toUpperCase())
      .join("") || "?"
  );
}

export default async function BoothQrPage({
  params,
}: {
  params: Promise<{ eventId: string; partnerId: string }>;
}) {
  const { eventId, partnerId } = await params;

  const event = await getOwnEvent(eventId);
  if (!event) {
    notFound();
  }

  const partner = await getPartnerById(eventId, partnerId);
  if (!partner) {
    notFound();
  }

  // QR prowadzi do trasy stoiska uczestnika (moduł grywalizacji). Trasa
  // /e/[slug]/booth/[token] powstaje osobno — kod działa, gdy tylko się pojawi.
  const origin = getOrigin(await headers());
  const boothUrl = `${origin}/e/${event.slug}/booth/${partner.qr_code_token}`;
  const qrDataUrl = await QRCode.toDataURL(boothUrl, { width: 600, margin: 2 });

  const tierLabel = partnerTierLabel(partner.tier);
  // Bez grywalizacji stoisko to prosty check-in (bez zadania) — instrukcja na plakacie mówi to samo.
  const steps = event.gamification_enabled
    ? ["Otwórz aparat w telefonie", "Zeskanuj kod", "Wykonaj zadanie przy stoisku"]
    : ["Otwórz aparat w telefonie", "Zeskanuj kod", "Potwierdź wizytę przy stoisku"];

  return (
    <div className="mx-auto flex w-full max-w-2xl flex-col gap-4 py-4 sm:p-6 print:max-w-none print:p-0">
      {/* Pasek narzędzi — ukryty na wydruku */}
      <div className="flex flex-wrap items-center justify-between gap-3 print:hidden">
        <Button asChild variant="outline" size="sm">
          <Link href={`/admin/events/${eventId}/partners/${partnerId}`}>
            <ArrowLeft className="size-4" aria-hidden="true" /> {partner.name}
          </Link>
        </Button>
        <div className="flex items-center gap-3">
          <span className="text-xs text-muted-foreground max-sm:hidden">Plakat A4 · postaw przy stoisku</span>
          <PrintButton />
        </div>
      </div>

      {/* Plakat do druku (A4, pionowo) */}
      <article
        style={getEventThemeStyle(event.primary_color)}
        className="flex w-full flex-col overflow-hidden rounded-2xl border bg-white text-center text-neutral-900 shadow-sm print:min-h-[280mm] print:rounded-none print:border-0 print:shadow-none"
      >
        <header className="flex items-center justify-center gap-3 bg-primary px-6 py-4 text-primary-foreground print:[print-color-adjust:exact]">
          {event.logo_url ? (
            // eslint-disable-next-line @next/next/no-img-element -- logo z publicznego bucketu
            <img src={event.logo_url} alt="" className="h-8 max-w-28 rounded bg-white object-contain p-0.5" />
          ) : null}
          <span className="truncate text-sm font-semibold print:text-xl">{event.name}</span>
        </header>

        <div className="flex flex-1 flex-col items-center justify-center gap-5 px-6 py-8 sm:px-10 sm:py-12 print:gap-8">
          {partner.logo_url ? (
            // eslint-disable-next-line @next/next/no-img-element -- logo partnera z publicznego bucketu
            <img src={partner.logo_url} alt="" className="h-16 max-w-56 object-contain" />
          ) : (
            <span
              aria-hidden="true"
              className="flex size-16 items-center justify-center rounded-2xl bg-neutral-100 text-xl font-bold text-neutral-700"
            >
              {initials(partner.name)}
            </span>
          )}
          <div className="flex flex-col items-center gap-1.5">
            {tierLabel && (
              <span className="text-xs font-semibold tracking-[0.2em] text-neutral-500 uppercase">
                Partner {tierLabel}
              </span>
            )}
            <h1 className="text-3xl font-bold tracking-tight sm:text-4xl print:text-6xl">{partner.name}</h1>
          </div>

          <div className="rounded-3xl border-4 border-primary p-3 print:[print-color-adjust:exact]">
            {/* eslint-disable-next-line @next/next/no-img-element -- data-URL QR */}
            <img
              src={qrDataUrl}
              alt={`Kod QR stoiska – ${partner.name}`}
              width={320}
              height={320}
              className="size-60 sm:size-80 print:size-[115mm]"
            />
          </div>

          <p className="text-2xl font-bold print:text-4xl">
            {event.gamification_enabled ? "Zeskanuj i wykonaj zadanie" : "Zeskanuj przy stoisku"}
          </p>

          <ol className="grid w-full max-w-md grid-cols-3 gap-2 text-sm text-neutral-600 print:max-w-xl print:text-lg">
            {steps.map((step, i) => (
              <li key={step} className="flex flex-col items-center gap-1.5">
                <span className="flex size-7 items-center justify-center rounded-full bg-primary text-xs font-bold text-primary-foreground print:[print-color-adjust:exact]">
                  {i + 1}
                </span>
                <span className="leading-tight">{step}</span>
              </li>
            ))}
          </ol>

          {partner.booth_location && (
            <p className="flex items-center gap-1.5 text-lg text-neutral-600">
              <MapPin className="size-5 shrink-0" aria-hidden="true" />
              {partner.booth_location}
            </p>
          )}
        </div>

      </article>
    </div>
  );
}
