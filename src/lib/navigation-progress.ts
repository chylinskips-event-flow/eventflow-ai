// Stan przejścia między stronami w aplikacji (kliknięcie linku → nowa strona z serwera).
// Zamiast plików loading.tsx: te opakowują stronę w Suspense, odpowiedź zaczyna się
// strumieniować przed sprawdzeniami w page.tsx, więc notFound() i redirect() przestają
// zwracać 404 i 3xx (zostaje 200). Tu wskaźnik działa tylko po stronie przeglądarki,
// przy nawigacji klienckiej — kody odpowiedzi przy wejściu z adresu zostają bez zmian.

export type NavigationState = {
  pending: boolean;
  /** Ścieżka docelowa z zapytaniem (np. „/admin/events/1/attendees?q=x”). */
  target: string | null;
};

const IDLE: NavigationState = { pending: false, target: null };

/** Po tym czasie wskaźnik znika sam (przejście anulowane albo przekierowanie na ten sam adres). */
export const NAVIGATION_TIMEOUT_MS = 10_000;

let state: NavigationState = IDLE;
let timeout: ReturnType<typeof setTimeout> | null = null;
const listeners = new Set<() => void>();

function emit() {
  for (const listener of listeners) listener();
}

export function startNavigation(target: string) {
  state = { pending: true, target };
  if (timeout) clearTimeout(timeout);
  timeout = setTimeout(finishNavigation, NAVIGATION_TIMEOUT_MS);
  emit();
}

export function finishNavigation() {
  if (timeout) clearTimeout(timeout);
  timeout = null;
  if (!state.pending) return;
  state = IDLE;
  emit();
}

export function subscribeNavigation(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export const getNavigationState = () => state;
export const getServerNavigationState = () => IDLE;

export type ClickInfo = {
  href: string | null;
  target: string | null;
  download: boolean;
  button: number;
  modifier: boolean;
};

/**
 * Cel kliknięcia, jeśli to przejście do innej strony tej samej aplikacji w tej samej karcie;
 * inaczej null (nowa karta, pobieranie, inna domena, mailto:, kotwica na tej samej stronie).
 */
export function internalNavigationTarget(click: ClickInfo, current: string): string | null {
  if (!click.href || click.button !== 0 || click.modifier || click.download) return null;
  if (click.target && click.target !== "_self") return null;
  let url: URL;
  let here: URL;
  try {
    here = new URL(current);
    url = new URL(click.href, here);
  } catch {
    return null;
  }
  if (url.origin !== here.origin) return null;
  const next = url.pathname + url.search;
  if (next === here.pathname + here.search) return null;
  return next;
}

/** Ścieżka bez zapytania. */
export function pathOf(target: string): string {
  const q = target.indexOf("?");
  return q === -1 ? target : target.slice(0, q);
}

/** Czy cel leży w obszarze `scope` (prefiks ścieżki; pusty = cała aplikacja). */
export function inScope(path: string, scope: string): boolean {
  if (!scope) return true;
  return path === scope || path.startsWith(`${scope}/`);
}
