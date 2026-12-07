"use client";

import { useEffect } from "react";
import { getEventColorVars } from "@/lib/event-theme";
import { BRAND_PREVIEW_READY, parseBrandPreviewMessage } from "@/lib/brand-preview-message";

const COLOR_VARS = ["--primary", "--primary-foreground", "--accent", "--accent-foreground", "--ring"] as const;

/**
 * Podgląd Brandingu na żywo: strona wydarzenia w ramce panelu (tryb podglądu) przyjmuje
 * niezapisany kolor i logo od panelu i nakłada je bez przeładowania. Poza ramką z tej samej
 * domeny nic nie robi.
 */
export function BrandPreviewBridge() {
  useEffect(() => {
    if (window.parent === window) return;
    if (new URLSearchParams(window.location.search).get("preview") !== "1") return;
    const origin = window.location.origin;

    function onMessage(event: MessageEvent) {
      if (event.origin !== origin || event.source !== window.parent) return;
      const state = parseBrandPreviewMessage(event.data, origin);
      if (!state) return;
      const root = document.querySelector<HTMLElement>("[data-event-theme]");
      if (root && state.color !== undefined) {
        if (state.color) {
          const vars = getEventColorVars(state.color);
          for (const key of COLOR_VARS) root.style.setProperty(key, vars[key]);
        } else {
          for (const key of COLOR_VARS) root.style.removeProperty(key);
        }
      }
      if (state.logoUrl !== undefined) {
        document.querySelectorAll<HTMLImageElement>("img[data-brand-logo]").forEach((img) => {
          const wrap = img.closest<HTMLElement>("[data-brand-logo-wrap]");
          if (state.logoUrl) {
            img.src = state.logoUrl;
            if (wrap) wrap.hidden = false;
          } else if (wrap) {
            wrap.hidden = true;
          }
        });
      }
      if (state.bannerUrl) {
        const bannerUrl = state.bannerUrl;
        document.querySelectorAll<HTMLImageElement>("img[data-brand-banner]").forEach((img) => {
          img.src = bannerUrl;
        });
      }
    }

    window.addEventListener("message", onMessage);
    window.parent.postMessage({ type: BRAND_PREVIEW_READY }, origin);
    return () => window.removeEventListener("message", onMessage);
  }, []);

  return null;
}
