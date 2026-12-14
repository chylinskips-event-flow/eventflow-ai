import type { Metadata } from "next";
import { CalendarDays, ExternalLink } from "lucide-react";
import { getEventSessionsForParticipant } from "@/lib/sessions";
import { getEventThemeStyle } from "@/lib/event-theme";
import { isProgramVisible } from "@/lib/event-stages";
import { pageStyleAttributes, parsePageStyle } from "@/lib/event-page-style";
import { AgendaSessionList } from "@/app/(participant)/e/[slug]/agenda/agenda-session-list";
import { EmbedFrame } from "../embed-frame";
import { loadEmbedEvent } from "../load-embed-event";

export const metadata: Metadata = { title: "Agenda", robots: { index: false, follow: false } };

/**
 * Agenda do osadzenia na stronie organizatora: ta sama lista sesji co na stronie wydarzenia
 * (dni, godziny, sale, ścieżki, prelegenci, „Trwa teraz” w czasie wydarzenia). Zmiany w panelu
 * widać od razu, bez ponownego wklejania kodu.
 */
export default async function EmbedAgendaPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const { event, eventUrl } = await loadEmbedEvent(slug);
  // Program ukryty do premiery etapu (event-stages.ts) — „Program pojawi się wkrótce”.
  const sessions = isProgramVisible(event) ? await getEventSessionsForParticipant(event.id) : [];

  return (
    <div
      style={getEventThemeStyle(event.primary_color)}
      {...pageStyleAttributes(parsePageStyle(event.page_style))}
      className="bg-transparent p-1"
    >
      <EmbedFrame slug={event.slug} page="agenda">
        <div className="mx-auto flex w-full max-w-3xl flex-col gap-4">
          {sessions.length > 0 ? (
            <AgendaSessionList
              slug={event.slug}
              sessions={sessions}
              isLive={event.status === "live"}
              timezone={event.timezone}
              readOnly
            />
          ) : (
            <section className="flex flex-col items-center gap-2 rounded-2xl border bg-card p-6 text-center text-sm shadow-sm">
              <CalendarDays className="size-8 text-muted-foreground" aria-hidden="true" />
              <p className="text-muted-foreground">Program pojawi się wkrótce.</p>
            </section>
          )}
          {sessions.length > 0 && (
            <p className="text-center text-xs text-muted-foreground">
              <a
                href={`${eventUrl}/agenda`}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 underline-offset-4 hover:underline"
              >
                Masz bilet? Ułóż swój plan w Mojej agendzie
                <ExternalLink className="size-3" aria-hidden="true" />
              </a>
            </p>
          )}
        </div>
      </EmbedFrame>
    </div>
  );
}
