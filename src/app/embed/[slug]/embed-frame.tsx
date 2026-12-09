"use client";

import { useEffect } from "react";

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
  useEffect(() => {
    const report = () =>
      window.parent.postMessage(
        { type: EMBED_HEIGHT_MESSAGE, slug, height: Math.ceil(document.documentElement.scrollHeight) },
        "*",
      );
    report();
    const observer = new ResizeObserver(report);
    observer.observe(document.body);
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

  return <>{children}</>;
}
