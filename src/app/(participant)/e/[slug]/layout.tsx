import type { Metadata } from "next";
import { Fraunces } from "next/font/google";
import { pageStyleAttributes, parsePageStyle } from "@/lib/event-page-style";
import { headers } from "next/headers";
import { hidesPlatformBranding } from "@/lib/platform-branding";
import { getCurrentAttendee } from "@/lib/attendee-session";
import { getEventBySlugForRegistration } from "@/lib/events";
import { getEventThemeStyle } from "@/lib/event-theme";
import { hasActiveMixerForAttendee } from "@/lib/mixer/participant";
import { canSeeGallery } from "@/lib/gallery-participant";
import { getOrigin } from "@/lib/request-origin";
import { buildEventBasePath } from "@/lib/event-url";
import { LegalFooter } from "@/components/legal-footer";
import { BottomNav } from "./bottom-nav";
import { PendingContent } from "@/components/navigation-progress";
import { ParticipantPageSkeleton } from "@/components/page-skeletons";

// Krój szeryfowy stylu „Klasyczny” (Branding → Styl strony); ładowany tylko na stronach wydarzeń.
const fraunces = Fraunces({ subsets: ["latin", "latin-ext"], variable: "--font-fraunces", display: "swap", style: ["normal", "italic"] });

// White-label: tytuły stron wydarzenia bez dopisku „· Eventro” (szablon z app/layout.tsx).
export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const { slug } = await params;
  const event = await getEventBySlugForRegistration(slug);
  if (!event || !(await hidesPlatformBranding(event.organization_id))) return {};
  return { title: { template: "%s", default: event.name } };
}

export default async function ParticipantEventLayout({
  params,
  children,
}: {
  params: Promise<{ slug: string }>;
  children: React.ReactNode;
}) {
  const { slug } = await params;
  const [attendee, event, requestHeaders] = await Promise.all([
    getCurrentAttendee(slug),
    getEventBySlugForRegistration(slug),
    headers(),
  ]);

  const origin = getOrigin(requestHeaders);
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
      <div style={themeStyle} {...pageAttrs} className={`${fraunces.variable} flex min-h-full flex-col`}>
        <div className="flex-1">
          <PendingContent scope={basePath} skeleton={<ParticipantPageSkeleton />}>
            {children}
          </PendingContent>
        </div>
        <LegalFooter baseUrl={legalBaseUrl} />
      </div>
    );
  }

  const hasMixer = await hasActiveMixerForAttendee(attendee.id);
  const hasGallery = await canSeeGallery(event, attendee);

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
    </div>
  );
}
