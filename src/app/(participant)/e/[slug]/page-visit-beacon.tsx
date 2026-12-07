"use client";

import { useEffect } from "react";
import { usePathname } from "next/navigation";

/**
 * Statystyki strony wydarzenia dla organizatora: odsłona przy każdej zmianie podstrony,
 * rejestracja na ekranie potwierdzenia. Bez ciasteczek i bez zewnętrznych skryptów.
 * Pomijamy podgląd organizatora (?preview=1) i przeglądarki z włączonym „Do Not Track” / GPC.
 */
export function PageVisitBeacon({ basePath }: { basePath: string }) {
  const pathname = usePathname();

  useEffect(() => {
    try {
      const search = new URLSearchParams(window.location.search);
      if (search.get("preview") === "1") return;
      const nav = navigator as Navigator & { globalPrivacyControl?: boolean };
      if (nav.doNotTrack === "1" || nav.globalPrivacyControl === true) return;
      const registration = /\/(welcome|checkout\/success)\/?$/.test(pathname);
      const payload = JSON.stringify({
        kind: registration ? "registration" : "view",
        path: pathname,
        referrer: document.referrer || null,
        utm_source: search.get("utm_source"),
        utm_medium: search.get("utm_medium"),
        utm_campaign: search.get("utm_campaign"),
      });
      const url = `${basePath}/visit`;
      if (!navigator.sendBeacon?.(url, new Blob([payload], { type: "application/json" }))) {
        void fetch(url, { method: "POST", body: payload, keepalive: true, headers: { "content-type": "application/json" } });
      }
    } catch {
      // Statystyki nigdy nie psują strony.
    }
  }, [pathname, basePath]);

  return null;
}
