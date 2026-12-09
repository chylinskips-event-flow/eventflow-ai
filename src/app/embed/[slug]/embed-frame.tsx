"use client";

import { useEffect, useRef } from "react";

export const EMBED_HEIGHT_MESSAGE = "eventro:embed-height";

/**
 * Widok osadzony na stronie organizatora (formularz, agenda, prelegenci): zgłasza wysokość treści
 * stronie nadrzędnej (embed.js dopasowuje ramkę) i liczy odwiedziny w statystykach wydarzenia —
 * źródłem jest strona, na której go osadzono.
 */
export function EmbedFrame({
  slug,
  page,
  children,
}: {
  slug: string;
  /** Podstrona w statystykach: formularz (register), podziękowanie (welcome), agenda, prelegenci. */
  page: "register" | "welcome" | "agenda" | "speakers";
  children: React.ReactNode;
}) {
  const contentRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = contentRef.current;
    if (!el) return;
    // Wysokość samej treści (dół bloku + odstęp), nie dokumentu: scrollHeight dokumentu nie spada
    // poniżej wysokości ramki, więc ramka nie zmniejszałaby się po wczytaniu krótszej treści.
    const report = () =>
      window.parent.postMessage(
        { type: EMBED_HEIGHT_MESSAGE, slug, height: Math.ceil(el.getBoundingClientRect().bottom + window.scrollY + 8) },
        "*",
      );
    report();
    const observer = new ResizeObserver(report);
    observer.observe(el);
    return () => observer.disconnect();
  }, [slug]);

  useEffect(() => {
    try {
      const nav = navigator as Navigator & { globalPrivacyControl?: boolean };
      if (nav.doNotTrack === "1" || nav.globalPrivacyControl === true) return;
      const payload = JSON.stringify({
        kind: page === "welcome" ? "registration" : "view",
        path: `/e/${slug}/${page}`,
        referrer: document.referrer || null,
        utm_source: new URLSearchParams(window.location.search).get("utm_source") ?? (document.referrer ? null : "embed"),
      });
      const url = `/e/${encodeURIComponent(slug)}/visit`;
      if (!navigator.sendBeacon?.(url, new Blob([payload], { type: "application/json" }))) {
        void fetch(url, { method: "POST", body: payload, keepalive: true, headers: { "content-type": "application/json" } });
      }
    } catch {
      // Statystyki nigdy nie psują formularza.
    }
  }, [slug, page]);

  return <div ref={contentRef}>{children}</div>;
}
