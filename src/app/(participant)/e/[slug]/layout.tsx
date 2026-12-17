import type { Metadata } from "next";
import { fraunces } from "@/lib/event-fonts";
import { pageStyleAttributes, parsePageStyle } from "@/lib/event-page-style";
import { headers } from "next/headers";
import { getCurrentAttendee } from "@/lib/attendee-session";
import { attendeeHasVisibleMixer, getPublicEventBySlug, getPublicOrgFlags } from "@/lib/public-event-cache";
import { getEventThemeStyle } from "@/lib/event-theme";
import { shouldSendToExternalSite } from "@/lib/external-site";
import { canSeeGallery } from "@/lib/gallery-participant";
import { getOrigin } from "@/lib/request-origin";
import { redirectIfEventRenamed } from "@/lib/event-renamed";
import { buildEventBasePath } from "@/lib/event-url";
import { LegalFooter } from "@/components/legal-footer";
import { BottomNav } from "./bottom-nav";
import { PageVisitBeacon } from "./page-visit-beacon";
import { BrandPreviewBridge } from "./brand-preview-bridge";
import { PendingContent } from "@/components/navigation-progress";
import { ParticipantPageSkeleton } from "@/components/page-skeletons";

// White-label: tytuły stron wydarzenia bez dopisku „· Eventro” (szablon z app/layout.tsx).
// Przekierowanie na stronę organizatora: podstrony w Eventro (rejestracja, kasa…) bez indeksowania.
export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const { slug } = await params;
  const event = await getPublicEventBySlug(slug);
  if (!event) return {};
  const metadata: Metadata = shouldSendToExternalSite(event) ? { robots: { index: false, follow: false } } : {};
  if ((await getPublicOrgFlags(event.organization_id)).hidePlatformBranding) {
    metadata.title = { template: "%s", default: event.name };
  }
  return metadata;
}

export default async function ParticipantEventLayout({
  params,
  children,
}: {
  params: Promise<{ slug: string }>;
  children: React.ReactNode;
}) {
  const { slug } = await params;
  const attendeePromise = getCurrentAttendee(slug);
  // Mixer startuje, gdy tylko znany jest uczestnik (bez czekania na wiersz wydarzenia).
  const hasMixerPromise = attendeePromise.then((a) => (a ? attendeeHasVisibleMixer(a.event_id, a.id) : false));
  // Obsłużone niżej (await) — tu tylko, żeby odrzucenie przy wcześniejszym błędzie nie było „nieobsłużone”.
  hasMixerPromise.catch(() => {});
  const [attendee, event, requestHeaders] = await Promise.all([
    attendeePromise,
    getPublicEventBySlug(slug),
    headers(),
  ]);

  const origin = getOrigin(requestHeaders);
  if (!event) await redirectIfEventRenamed(slug, requestHeaders, origin);
  const basePath = buildEventBasePath(slug, origin);
  // Na subdomenie wydarzenia ścieżki względne trafiają do /e/{slug}/…, więc linki prawne
  // prowadzą na adres główny.
  const rootDomain = process.env.NEXT_PUBLIC_ROOT_DOMAIN;
  const legalBaseUrl = basePath === "" && rootDomain ? `https://${rootDomain}` : "";

  // Kolor akcentu organizatora nadpisuje tokeny --primary/--accent/--ring na wszystkich
  // stronach wydarzenia. Bez własnego koloru zostaje globalny branding.
  const themeStyle = getEventThemeStyle(event?.primary_color);
  const pageAttrs = pageStyleAttributes(parsePageStyle(event?.page_style));

  if (!attendee) {
    return (
      <div data-event-theme style={themeStyle} {...pageAttrs} className={`${fraunces.variable} flex min-h-full flex-col`}>
        <div className="flex-1">
          <PendingContent scope={basePath} skeleton={<ParticipantPageSkeleton />}>
            {children}
          </PendingContent>
        </div>
        <LegalFooter baseUrl={legalBaseUrl} />
        <PageVisitBeacon basePath={basePath} />
        <BrandPreviewBridge />
      </div>
    );
  }

  // Równolegle; obie funkcje są w cache() — strona główna w tym samym żądaniu nie pyta bazy drugi raz.
  const [hasMixer, hasGallery] = await Promise.all([hasMixerPromise, canSeeGallery(event, attendee)]);

  return (
    <div style={themeStyle} {...pageAttrs} className={`${fraunces.variable} flex min-h-full flex-col`}>
      <div className="flex-1 pb-16 md:pb-0">
        <PendingContent scope={basePath} skeleton={<ParticipantPageSkeleton />}>
          {children}
        </PendingContent>
        <LegalFooter baseUrl={legalBaseUrl} />
      </div>
      <BottomNav
        slug={slug}
        gamificationEnabled={event?.gamification_enabled ?? false}
        hasMixer={hasMixer}
        hasGallery={hasGallery}
        basePath={basePath}
      />
      <PageVisitBeacon basePath={basePath} />
    </div>
  );
}
