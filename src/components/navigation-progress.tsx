"use client";

import { Suspense, useEffect, useState, useSyncExternalStore } from "react";
import { usePathname, useSearchParams } from "next/navigation";
import {
  finishNavigation,
  getNavigationState,
  getServerNavigationState,
  inScope,
  internalNavigationTarget,
  pathOf,
  startNavigation,
  subscribeNavigation,
} from "@/lib/navigation-progress";

function useNavigationState() {
  return useSyncExternalStore(subscribeNavigation, getNavigationState, getServerNavigationState);
}

/** Kolor paska: akcent z miejsca kliknięcia (strony wydarzenia mają własny --primary). */
let barColor: string | null = null;

/**
 * Nasłuch kliknięć w linki i zakończenia przejścia (zmiana adresu).
 * Liczą się tylko kliknięcia obsłużone przez router — <Link> z next/link anuluje domyślną
 * akcję przeglądarki. Zwykłe <a> (pobieranie CSV/PDF, pełne przeładowanie) pomijamy:
 * pobranie pliku nie zmienia adresu, więc wskaźnik zostałby na ekranie. Nasłuch na window
 * w fazie bąbelkowania — po handlerze Reacta podpiętym do dokumentu.
 * Link, który sam anuluje przejście, oznacz `data-no-progress`.
 */
function NavigationEvents() {
  const pathname = usePathname();
  const search = useSearchParams().toString();

  useEffect(() => {
    finishNavigation();
  }, [pathname, search]);

  useEffect(() => {
    function onClick(e: MouseEvent) {
      if (!e.defaultPrevented) return;
      const anchor = (e.target as Element | null)?.closest?.("a");
      if (!anchor) return;
      const target = internalNavigationTarget(
        {
          href: anchor.getAttribute("href"),
          target: anchor.getAttribute("target"),
          download: anchor.hasAttribute("download"),
          button: e.button,
          modifier: e.metaKey || e.ctrlKey || e.shiftKey || e.altKey,
        },
        window.location.href,
      );
      if (!target || anchor.closest("[data-no-progress]")) return;
      barColor = getComputedStyle(anchor).getPropertyValue("--primary").trim() || null;
      startNavigation(target);
    }
    function onPopState() {
      finishNavigation();
    }
    window.addEventListener("click", onClick);
    window.addEventListener("popstate", onPopState);
    return () => {
      window.removeEventListener("click", onClick);
      window.removeEventListener("popstate", onPopState);
    };
  }, []);

  return null;
}

/** Cienki pasek u góry ekranu podczas przejścia między stronami. */
function ProgressBar() {
  const { pending } = useNavigationState();
  return (
    <div aria-hidden="true" className="pointer-events-none fixed inset-x-0 top-0 z-[100] h-[3px]">
      <div
        data-pending={pending}
        className="nav-progress h-full w-full"
        style={{ background: (pending && barColor) || "var(--primary)" }}
      />
    </div>
  );
}

/** Wskaźnik przejść — raz, w głównym layoucie. */
export function NavigationProgress() {
  return (
    <>
      <Suspense fallback={null}>
        <NavigationEvents />
      </Suspense>
      <ProgressBar />
    </>
  );
}

/** Szkielet zamiast treści dopiero po chwili — szybkie przejścia nie migają. */
const SKELETON_DELAY_MS = 200;

/**
 * Obszar treści, który podczas przejścia do innej strony w `scope` pokazuje szkielet
 * (jak loading.tsx, ale bez zmiany kodów odpowiedzi). Zmiana samego zapytania
 * (filtry, zakładki) zostawia treść — wtedy widać tylko pasek u góry.
 * Treść zostaje zamontowana (ukryta), więc anulowane przejście nie gubi stanu formularzy.
 */
export function PendingContent({
  scope,
  skeleton,
  children,
}: {
  /** Prefiks ścieżek obszaru, np. „/admin/events/123”; pusty = cała aplikacja. */
  scope: string;
  skeleton: React.ReactNode;
  children: React.ReactNode;
}) {
  const { pending, target } = useNavigationState();
  const pathname = usePathname();
  const targetPath = pending && target ? pathOf(target) : null;
  const active = targetPath !== null && targetPath !== pathname && inScope(targetPath, scope);
  const [delayedFor, setDelayedFor] = useState<string | null>(null);

  useEffect(() => {
    if (!active || !target) return;
    const t = setTimeout(() => setDelayedFor(target), SKELETON_DELAY_MS);
    return () => clearTimeout(t);
  }, [active, target]);

  const visible = active && delayedFor === target;

  return (
    <>
      <div hidden={visible}>{children}</div>
      {visible && (
        <div role="status" aria-live="polite" aria-busy="true">
          <span className="sr-only">Ładowanie strony…</span>
          {skeleton}
        </div>
      )}
    </>
  );
}
