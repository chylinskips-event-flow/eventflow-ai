"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Eye } from "lucide-react";
import { SectionFrame } from "@/components/event-sections/section-frame";
import { SectionView } from "@/components/event-sections/section-view";
import type { EventSection } from "@/lib/event-sections";
import { parseSectionStyle } from "@/lib/event-section-style";
import { pageStyleAttributes, parsePageStyle } from "@/lib/event-page-style";
import { getEventThemeStyle } from "@/lib/event-theme";
import { fraunces } from "@/lib/event-fonts";
import { lookupFrom, sectionMarkdownTexts } from "@/lib/section-markdown";
import { previewSectionMarkdown } from "./event-sections-actions";

/** Ustawienia strony potrzebne podglądowi (kolor, styl strony, daty do odliczania). */
export type PreviewEvent = {
  id: string;
  primaryColor: string | null;
  pageStyle: unknown;
  startsAt: string | null;
  endsAt: string | null;
};

/** Szerokość, w jakiej rysujemy sekcję (komputer) — potem zmniejszamy ją do szerokości panelu. */
const CANVAS_WIDTH = 1100;

/**
 * Podgląd sekcji na żywo: te same komponenty co strona wydarzenia, z niezapisaną treścią i wyglądem.
 * Markdown zamienia serwer (z opóźnieniem, przy zmianie tekstu); reszta zmienia się od razu.
 */
export function SectionLivePreview({
  event,
  section,
  content,
  style,
}: {
  event: PreviewEvent;
  section: Pick<EventSection, "id" | "type">;
  content: Record<string, unknown>;
  /** Wygląd do pokazania (szkic z okna „Wygląd”); domyślnie zapisany w treści. */
  style?: unknown;
}) {
  const [html, setHtml] = useState<Record<string, string>>({});
  const [failed, setFailed] = useState(false);
  const texts = sectionMarkdownTexts(section.type, content);
  const missing = texts.filter((t) => !(t in html));
  const missingKey = JSON.stringify(missing);

  useEffect(() => {
    const wanted = JSON.parse(missingKey) as string[];
    if (!wanted.length) return;
    let cancelled = false;
    const timer = setTimeout(async () => {
      try {
        const res = await previewSectionMarkdown(event.id, wanted);
        if (cancelled) return;
        if (res.ok && res.html) {
          setFailed(false);
          setHtml((prev) => ({ ...prev, ...res.html }));
        } else setFailed(true);
      } catch {
        if (!cancelled) setFailed(true);
      }
    }, 350);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [missingKey, event.id]);

  // Skala: sekcja rysowana na szerokości komputera, zmniejszona do szerokości panelu.
  const outer = useRef<HTMLDivElement>(null);
  const inner = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(0.5);
  const [height, setHeight] = useState(0);
  useLayoutEffect(() => {
    const o = outer.current;
    const i = inner.current;
    if (!o || !i) return;
    const update = () => {
      const s = Math.min(1, o.clientWidth / CANVAS_WIDTH);
      setScale(s);
      setHeight(i.scrollHeight * s);
    };
    update();
    const ro = new ResizeObserver(update);
    ro.observe(o);
    ro.observe(i);
    return () => ro.disconnect();
  }, []);

  const preview: EventSection = {
    id: section.id,
    event_id: event.id,
    type: section.type,
    position: 0,
    enabled: true,
    content: { ...content, style: style ?? content.style },
    created_at: "",
    updated_at: "",
  };
  const pageAttrs = pageStyleAttributes(parsePageStyle(event.pageStyle));

  return (
    <div className="flex min-w-0 flex-col gap-2" data-live-preview="">
      <p className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
        <Eye className="size-3.5" aria-hidden />
        Podgląd na stronie
        {failed && <span className="font-normal normal-case tracking-normal text-amber-700">· tekst odświeży się po zapisie</span>}
      </p>
      <div ref={outer} className="w-full min-w-0 overflow-hidden rounded-xl border bg-background shadow-inner" style={{ height: height || undefined }}>
        <div
          ref={inner}
          aria-hidden
          inert
          style={{ width: CANVAS_WIDTH, transform: `scale(${scale})`, transformOrigin: "top left", ...getEventThemeStyle(event.primaryColor) }}
          {...pageAttrs}
          className={`${fraunces.variable} pointer-events-none bg-background text-foreground`}
        >
          <SectionFrame sectionId={section.id} style={parseSectionStyle(preview.content.style)} primaryColor={event.primaryColor}>
            <SectionView
              section={preview}
              event={{ startsAt: event.startsAt, endsAt: event.endsAt }}
              md={lookupFrom(html)}
            />
          </SectionFrame>
        </div>
      </div>
      {height < 2 && <p className="text-xs text-muted-foreground">Uzupełnij treść, a podgląd pojawi się tutaj.</p>}
    </div>
  );
}
