import type { Metadata } from "next";
import { Mic } from "lucide-react";
import { getEventSpeakersForParticipant } from "@/lib/speakers";
import { getEventThemeStyle } from "@/lib/event-theme";
import { isProgramVisible } from "@/lib/event-stages";
import { pageStyleAttributes, parsePageStyle } from "@/lib/event-page-style";
import { SpeakerList } from "@/app/(participant)/e/[slug]/speaker-list";
import { EmbedFrame } from "../embed-frame";
import { loadEmbedEvent } from "../load-embed-event";

export const metadata: Metadata = { title: "Prelegenci", robots: { index: false, follow: false } };

/** Prelegenci do osadzenia na stronie organizatora: ta sama siatka co na stronie wydarzenia. */
export default async function EmbedSpeakersPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const { event } = await loadEmbedEvent(slug);
  // Prelegenci należą do programu — ukryci do premiery etapu (event-stages.ts).
  const speakers = isProgramVisible(event) ? await getEventSpeakersForParticipant(event.id) : [];

  return (
    <div
      style={getEventThemeStyle(event.primary_color)}
      {...pageStyleAttributes(parsePageStyle(event.page_style))}
      className="bg-transparent p-1"
    >
      <EmbedFrame slug={event.slug} page="speakers">
        <div className="mx-auto w-full max-w-5xl">
          {speakers.length > 0 ? (
            <SpeakerList speakers={speakers} />
          ) : (
            <section className="flex flex-col items-center gap-2 rounded-2xl border bg-card p-6 text-center text-sm shadow-sm">
              <Mic className="size-8 text-muted-foreground" aria-hidden="true" />
              <p className="text-muted-foreground">Lista prelegentów pojawi się wkrótce.</p>
            </section>
          )}
        </div>
      </EmbedFrame>
    </div>
  );
}
