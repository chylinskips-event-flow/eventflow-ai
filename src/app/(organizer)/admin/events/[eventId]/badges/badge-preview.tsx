import { QrCode } from "lucide-react";
import { cn } from "@/lib/utils";

// Odwzorowanie układu z badge-pdf.tsx (A6, 105 × 148 mm) w HTML — podgląd w Ustawieniach.
// Kolory i reguły jak w PDF: akcent = primary_color (domyślnie #1a1a2e), z własnym tłem nagłówek
// ma ciemną nakładkę i pokazuje tylko logo, a imię i nazwisko leżą na białej karcie.

const DEFAULT_ACCENT = "#1a1a2e";

function isLight(hex: string): boolean {
  const c = hex.replace("#", "");
  if (!/^[0-9a-f]{6}$/i.test(c)) return false;
  const lin = (x: number) => (x <= 0.03928 ? x / 12.92 : Math.pow((x + 0.055) / 1.055, 2.4));
  const [r, g, b] = [0, 2, 4].map((i) => lin(parseInt(c.slice(i, i + 2), 16) / 255));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.35;
}

export function BadgePreview({
  eventName,
  logoUrl,
  primaryColor,
  badgeBgUrl,
  className,
  caption = "Przykład · A6, 105 × 148 mm",
  avatar = "zdjecie_lub_inicjaly",
}: {
  /** Tryb kółka: w podglądzie bez zdjęcia — inicjały tylko w trybie domyślnym. */
  avatar?: "zdjecie_lub_inicjaly" | "zdjecie" | "brak";
  eventName: string;
  logoUrl: string | null;
  primaryColor: string | null;
  badgeBgUrl: string | null;
  className?: string;
  caption?: string;
}) {
  const accent = primaryColor ?? DEFAULT_ACCENT;
  const hasBg = Boolean(badgeBgUrl);
  const showTitle = !hasBg;
  const showHeader = showTitle || Boolean(logoUrl);

  return (
    <figure className={cn("flex flex-col items-center gap-2", className)}>
      <div
        role="img"
        aria-label={`Podgląd identyfikatora: ${hasBg ? "własne tło" : "pasek w kolorze akcentu"}`}
        className="relative flex w-full flex-col overflow-hidden rounded-xl border bg-white text-[#111] shadow-md"
        style={{ aspectRatio: "105 / 148" }}
      >
        {badgeBgUrl && (
          // eslint-disable-next-line @next/next/no-img-element -- tło z publicznego bucketu
          <img src={badgeBgUrl} alt="" className="absolute inset-0 size-full object-cover" />
        )}
        <div className="relative flex flex-1 flex-col">
          {showHeader && (
            <div
              className="flex items-center gap-2 px-3 py-2.5"
              style={hasBg ? { backgroundColor: "rgba(0,0,0,0.55)" } : { backgroundColor: accent }}
            >
              {logoUrl && (
                // eslint-disable-next-line @next/next/no-img-element -- logo z publicznego bucketu
                <img src={logoUrl} alt="" className="size-7 shrink-0 object-contain" />
              )}
              {showTitle && (
                <span
                  className="line-clamp-2 text-[10px] leading-tight font-bold"
                  style={{ color: isLight(accent) ? "#111111" : "#ffffff" }}
                >
                  {eventName}
                </span>
              )}
            </div>
          )}

          <div className="flex flex-1 flex-col items-center justify-center gap-2 px-3 py-2">
            {avatar === "zdjecie_lub_inicjaly" && (
              <span
                className={cn(
                  "flex size-14 items-center justify-center rounded-full bg-[#4f46e5] text-lg font-bold text-white",
                  hasBg && "border-2 border-white",
                )}
              >
                AN
              </span>
            )}
            <span
              className={cn(
                "flex flex-col items-center text-center",
                hasBg && "self-stretch rounded-lg bg-white/90 px-2 py-1.5",
              )}
            >
              <span className="text-[13px] leading-tight font-bold">Anna Nowak</span>
              <span className="text-[8px] text-[#555]">DataHub · Analityczka danych</span>
            </span>
            <span className="flex flex-col items-center rounded-lg bg-white px-2 py-1.5">
              <QrCode className="size-12 text-[#111]" strokeWidth={1.25} aria-hidden="true" />
              <span className="mt-0.5 text-[6px] text-[#888]">Zeskanuj, by wymienić kontakt</span>
            </span>
          </div>

          {!hasBg && <div className="h-1.5" style={{ backgroundColor: accent }} />}
        </div>
      </div>
      <figcaption className="text-xs text-muted-foreground">{caption}</figcaption>
    </figure>
  );
}
