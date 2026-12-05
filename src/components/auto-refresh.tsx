"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";

/**
 * Odświeża dane strony (router.refresh — bez przeładowania i bez utraty przewinięcia) co
 * `intervalMs`, tylko gdy karta jest widoczna, oraz od razu po powrocie do karty.
 */
export function AutoRefresh({ intervalMs = 30_000 }: { intervalMs?: number }) {
  const router = useRouter();
  useEffect(() => {
    const tick = () => {
      if (document.visibilityState === "visible") router.refresh();
    };
    const id = window.setInterval(tick, intervalMs);
    document.addEventListener("visibilitychange", tick);
    return () => {
      window.clearInterval(id);
      document.removeEventListener("visibilitychange", tick);
    };
  }, [router, intervalMs]);
  return null;
}
