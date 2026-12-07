"use client";

import { useEffect, useRef, useState } from "react";
import { ExternalLink, Monitor, Smartphone } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { BRAND_PREVIEW_READY, BRAND_PREVIEW_UPDATE } from "@/lib/brand-preview-message";

const FRAME_WIDTH = { desktop: 1280, mobile: 390 } as const;
const VISIBLE_HEIGHT = { desktop: 560, mobile: 640 } as const;
type Device = keyof typeof FRAME_WIDTH;

/**
 * Pełny podgląd strony wydarzenia w Brandingu: prawdziwa strona (tryb podglądu organizatora)
 * w ramce, z niezapisanym kolorem i wybranym logo nakładanymi na żywo, bez przeładowania.
 */
export function BrandLivePreview({
  slug,
  color,
  logoUrl,
  bannerUrl,
  forceBannerLayout = false,
  description = "Kolor i wybrane logo widać od razu, jeszcze przed zapisem.",
}: {
  slug: string;
  /** Kolor akcentu #rrggbb albo null (kolory domyślne); pominięty — kolor z bazy. */
  color?: string | null;
  /** Logo; pominięte — logo z bazy. */
  logoUrl?: string | null;
  /** Wybrany baner; pominięty — baner z bazy. */
  bannerUrl?: string | null;
  /** Układ strony z banerem, choć baner nie jest zapisany (podgląd wybranego pliku). */
  forceBannerLayout?: boolean;
  description?: string;
}) {
  const [device, setDevice] = useState<Device>("desktop");
  const [loaded, setLoaded] = useState(false);
  const [width, setWidth] = useState(0);
  const boxRef = useRef<HTMLDivElement>(null);
  const frameRef = useRef<HTMLIFrameElement>(null);
  const stateRef = useRef<Record<string, string | null>>({});
  const src = `/e/${encodeURIComponent(slug)}?preview=1${forceBannerLayout ? "&pv_banner=1" : ""}`;

  const post = () => {
    frameRef.current?.contentWindow?.postMessage(
      { type: BRAND_PREVIEW_UPDATE, ...stateRef.current },
      window.location.origin,
    );
  };

  // Strona w ramce zgłasza gotowość (także po każdym przeładowaniu) — wtedy wysyłamy bieżący stan.
  useEffect(() => {
    function onMessage(event: MessageEvent) {
      if (event.origin !== window.location.origin) return;
      if (event.source !== frameRef.current?.contentWindow) return;
      if ((event.data as { type?: unknown } | null)?.type === BRAND_PREVIEW_READY) post();
    }
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, []);

  // Bieżący stan w ref (dla odpowiedzi na „gotowe”) i od razu do ramki.
  useEffect(() => {
    // Tylko podane pola — pominięte zostają na stronie bez zmian (stan z bazy).
    const next: Record<string, string | null> = {};
    if (color !== undefined) next.color = color;
    if (logoUrl !== undefined) next.logoUrl = logoUrl;
    if (bannerUrl !== undefined) next.bannerUrl = bannerUrl;
    stateRef.current = next;
    post();
  }, [color, logoUrl, bannerUrl]);

  useEffect(() => {
    const box = boxRef.current;
    if (!box) return;
    const observer = new ResizeObserver(([entry]) => setWidth(entry.contentRect.width));
    observer.observe(box);
    return () => observer.disconnect();
  }, []);

  const frameWidth = FRAME_WIDTH[device];
  const scale = width ? Math.min(1, width / frameWidth) : 0;
  const visible = VISIBLE_HEIGHT[device];

  return (
    <section className="flex flex-col gap-3 rounded-2xl border bg-card p-4 shadow-xs" aria-labelledby="brand-live-title">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 id="brand-live-title" className="text-sm font-semibold">
            Podgląd strony wydarzenia
          </h3>
          <p className="text-xs text-muted-foreground">{description}</p>
        </div>
        <div className="flex items-center gap-1">
          <div className="flex rounded-lg border p-0.5" role="group" aria-label="Urządzenie">
            {(["desktop", "mobile"] as const).map((d) => {
              const Icon = d === "desktop" ? Monitor : Smartphone;
              return (
                <button
                  key={d}
                  type="button"
                  aria-pressed={device === d}
                  onClick={() => setDevice(d)}
                  className={cn(
                    "flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium transition-colors",
                    device === d ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:text-foreground",
                  )}
                >
                  <Icon className="size-3.5" aria-hidden="true" />
                  {d === "desktop" ? "Komputer" : "Telefon"}
                </button>
              );
            })}
          </div>
          <Button asChild variant="ghost" size="sm">
            <a href={src} target="_blank" rel="noopener noreferrer" aria-label="Otwórz podgląd w nowej karcie">
              <ExternalLink className="size-4" aria-hidden="true" />
            </a>
          </Button>
        </div>
      </div>
      <div ref={boxRef} className="relative overflow-hidden rounded-xl border bg-muted/40" style={{ height: visible }}>
        {!loaded && (
          <p className="absolute inset-0 flex items-center justify-center text-sm text-muted-foreground">
            Wczytywanie podglądu...
          </p>
        )}
        {scale > 0 && (
          <iframe
            ref={frameRef}
            key={`${device}:${src}`}
            src={src}
            title="Podgląd strony wydarzenia"
            onLoad={() => {
              setLoaded(true);
              post();
            }}
            className="absolute top-0 left-1/2 origin-top border-0 bg-background"
            style={{
              width: frameWidth,
              height: visible / scale,
              transform: `translateX(-50%) scale(${scale})`,
            }}
          />
        )}
      </div>
    </section>
  );
}
