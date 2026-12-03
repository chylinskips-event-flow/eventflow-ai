import type { Metadata } from "next";
import { Camera, Clock, Images, Link2Off, UserRound } from "lucide-react";
import { EventBrandMark } from "@/components/event-brand-mark";
import { hidesPlatformBranding, pageTitle } from "@/lib/platform-branding";
import { StatusScreen } from "@/components/status-screen";
import { resolveUploadLink } from "@/lib/gallery";
import { formatDateTime } from "@/lib/format";
import { MAX_PHOTOS_PER_EVENT } from "@/lib/gallery-core";
import { PhotographerUpload } from "./photographer-upload";

// Strona fotografa — tylko wgrywanie (bez podglądu galerii), bez logowania.
// Dostęp = znajomość tokenu linku, unieważnialnego przez organizatora.

// Przetwarzanie zdjęć (sharp, HEIC) w akcjach tej strony — więcej czasu niż domyślnie.
export const maxDuration = 60;

type Props = { params: Promise<{ token: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { token } = await params;
  const ctx = await resolveUploadLink(token);
  const hidden = ctx ? await hidesPlatformBranding(ctx.event.organization_id) : false;
  return {
    title: pageTitle(ctx ? `${ctx.event.name} — wgrywanie zdjęć` : "Wgrywanie zdjęć", hidden),
    robots: { index: false, follow: false },
  };
}

export default async function PhotographerPage({ params }: Props) {
  const { token } = await params;
  const ctx = await resolveUploadLink(token);

  if (!ctx) {
    return (
      <StatusScreen icon={Link2Off} title="Link jest nieaktywny">
        <p>Link do wgrywania zdjęć wygasł albo został unieważniony. Poproś organizatora o nowy link.</p>
      </StatusScreen>
    );
  }

  const { link, event } = ctx;
  const hidePlatform = await hidesPlatformBranding(event.organization_id);
  const expires = formatDateTime(link.expires_at, null);

  const limit = link.max_photos
    ? `Limit tego linku: ${link.max_photos} zdjęć`
    : `Limit wydarzenia: ${MAX_PHOTOS_PER_EVENT} zdjęć`;

  return (
    <main className="relative isolate min-h-screen px-4 py-8 sm:py-12">
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 top-0 -z-10 h-72"
        style={{
          background:
            "radial-gradient(60% 100% at 50% 0%, color-mix(in oklab, var(--primary) 12%, transparent), transparent 75%)",
        }}
      />
      <div className="mx-auto flex w-full max-w-lg flex-col gap-6">
        <EventBrandMark hidePlatform={hidePlatform} event={event} />
        <section className="flex flex-col gap-5 rounded-3xl border bg-card p-5 shadow-lg shadow-black/5 sm:p-7">
          <div className="flex items-start gap-4">
            <span className="flex size-12 shrink-0 items-center justify-center rounded-2xl bg-primary/10 text-primary">
              <Camera className="size-6" aria-hidden="true" />
            </span>
            <div className="flex min-w-0 flex-col gap-0.5">
              <p className="text-sm font-medium text-primary">Wgrywanie zdjęć</p>
              <h1 className="text-2xl leading-tight font-bold tracking-tight text-balance">{event.name}</h1>
            </div>
          </div>

          <ul className="flex flex-wrap gap-2 text-xs">
            <li className="inline-flex items-center gap-1.5 rounded-full border bg-muted/50 px-2.5 py-1">
              <UserRound className="size-3.5 text-muted-foreground" aria-hidden="true" />
              Fotograf: <span className="font-medium">{link.label}</span>
            </li>
            <li className="inline-flex items-center gap-1.5 rounded-full border bg-muted/50 px-2.5 py-1">
              <Images className="size-3.5 text-muted-foreground" aria-hidden="true" />
              {limit}
            </li>
            {expires && (
              <li className="inline-flex items-center gap-1.5 rounded-full border bg-muted/50 px-2.5 py-1">
                <Clock className="size-3.5 text-muted-foreground" aria-hidden="true" />
                Link ważny do {expires}
              </li>
            )}
          </ul>

          <p className="text-sm text-muted-foreground">
            Wybierz zdjęcia z telefonu lub komputera — możesz zaznaczyć wiele naraz. Zdjęcia trafiają do
            organizatora; ta strona nie pokazuje galerii.
          </p>

          <div className="border-t pt-5">
            <PhotographerUpload token={token} />
          </div>
        </section>
      </div>
    </main>
  );
}
