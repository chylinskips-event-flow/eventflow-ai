import type { EventSection } from "@/lib/event-sections";
import { renderMarkdown } from "@/lib/markdown";
import { lookupFrom, sectionMarkdownTexts } from "@/lib/section-markdown";
import { SectionView, type SectionEventInfo } from "./section-view";

export type { SectionEventInfo } from "./section-view";

/** Sekcja na stronie wydarzenia: Markdown renderowany na serwerze, potem wspólny widok sekcji. */
export async function EventSectionBlock({ section, event }: { section: EventSection; event: SectionEventInfo }) {
  const texts = sectionMarkdownTexts(section.type, (section.content ?? {}) as Record<string, unknown>);
  const html = await Promise.all(texts.map((t) => renderMarkdown(t)));
  const map = Object.fromEntries(texts.map((t, i) => [t, html[i]]));
  return <SectionView section={section} event={event} md={lookupFrom(map)} />;
}

/** Kilka sekcji po kolei (np. podgląd). */
export function EventSectionsRenderer({ sections, event }: { sections: EventSection[]; event: SectionEventInfo }) {
  if (!sections.length) return null;
  return (
    <>
      {sections.map((section) => (
        <EventSectionBlock key={section.id} section={section} event={event} />
      ))}
    </>
  );
}
