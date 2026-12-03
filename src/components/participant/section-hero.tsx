import Link from "next/link";
import type { LucideIcon } from "lucide-react";
import { ChevronLeft } from "lucide-react";
import { cn } from "@/lib/utils";
import { HeroBackdrop } from "./hero-backdrop";

/** Ikona sekcji w półprzezroczystym kafelku. Przekaż jako `media` do SectionHero. */
export function SectionHeroMedia({ icon: Icon }: { icon: LucideIcon }) {
  return (
    <div className="flex size-14 shrink-0 items-center justify-center rounded-2xl bg-white/15 ring-1 ring-white/20 backdrop-blur-sm">
      <Icon className="size-7" />
    </div>
  );
}

/**
 * Nagłówek podstrony panelu uczestnika — kolorowa karta w barwach wydarzenia,
 * spójna z nagłówkiem panelu i formularzy. Jeden wzór dla wszystkich podstron.
 */
export function SectionHero({
  headline,
  headlineAccent,
  eyebrow,
  subtitle,
  media,
  callout,
  imageSrc,
  imageAlt,
  backHref,
  backLabel = "Wróć",
  actions,
  backgroundSrc,
  className,
}: {
  headline: string;
  /** Druga część tytułu, lekko przygaszona (np. „Poznaj" + „prelegentów"). */
  headlineAccent?: string;
  /** Mała linia nad tytułem — zwykle nazwa wydarzenia. */
  eyebrow?: string;
  subtitle?: string;
  /** Opcjonalna ikona po prawej (np. <SectionHeroMedia icon={Gift} />). */
  media?: React.ReactNode;
  /** Mały pill nad tytułem (np. „Małe punkty. Wielkie możliwości."). */
  callout?: string;
  /** Zdjęcie wtapiane w prawą krawędź karty (od sm). */
  imageSrc?: string;
  imageAlt?: string;
  backHref?: string;
  backLabel?: string;
  /** Przyciski pod opisem (np. link do powiązanej podstrony). */
  actions?: React.ReactNode;
  /** Grafika wydarzenia (banner) jako tło zamiast koloru — z przyciemnieniem dla czytelności. */
  backgroundSrc?: string | null;
  className?: string;
}) {
  return (
    <header
      className={cn(
        "relative isolate overflow-hidden rounded-3xl shadow-sm",
        backgroundSrc ? "bg-neutral-900 text-white" : "bg-primary text-primary-foreground",
        className,
      )}
    >
      {backgroundSrc ? (
        <>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={backgroundSrc} alt="" aria-hidden="true" className="absolute inset-0 -z-10 h-full w-full object-cover" />
          <div
            aria-hidden="true"
            className="absolute inset-0 -z-10 bg-gradient-to-r from-black/80 via-black/60 to-black/30"
          />
        </>
      ) : (
        <HeroBackdrop />
      )}

      {imageSrc && !backgroundSrc && (
        <div className="absolute inset-y-0 right-0 hidden w-[40%] sm:block" aria-hidden={imageAlt ? undefined : true}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={imageSrc}
            alt={imageAlt ?? ""}
            loading="lazy"
            className="absolute inset-0 h-full w-full object-cover opacity-90"
            style={{
              maskImage: "linear-gradient(to right, transparent 0%, #000 60%)",
              WebkitMaskImage: "linear-gradient(to right, transparent 0%, #000 60%)",
            }}
          />
        </div>
      )}

      <div className="relative flex items-center gap-4 px-5 py-6 sm:px-7 sm:py-7">
        <div className={cn("flex min-w-0 flex-1 flex-col", imageSrc && !backgroundSrc && "sm:max-w-[60%]")}>
          {backHref && (
            <Link
              href={backHref}
              className="mb-3 -ml-1 inline-flex w-fit items-center gap-0.5 rounded-md px-1 text-sm font-medium opacity-85 transition-opacity hover:opacity-100 focus-visible:outline-2 focus-visible:outline-current"
            >
              <ChevronLeft className="size-4" aria-hidden="true" />
              {backLabel}
            </Link>
          )}
          {callout && (
            <span className="mb-2 inline-flex w-fit items-center rounded-full bg-white/15 px-2.5 py-0.5 text-[11px] font-medium">
              {callout}
            </span>
          )}
          {eyebrow && (
            <p className="mb-1 truncate text-xs font-semibold uppercase tracking-wider opacity-80">
              {eyebrow}
            </p>
          )}
          <h1 className="text-2xl font-bold leading-tight tracking-tight sm:text-3xl">
            {headline}
            {headlineAccent && (
              <>
                {" "}
                <span className="opacity-80">{headlineAccent}</span>
              </>
            )}
          </h1>
          {subtitle && (
            <p className="mt-2 max-w-prose text-sm leading-relaxed opacity-90">{subtitle}</p>
          )}
          {actions && <div className="mt-4 flex flex-wrap gap-2">{actions}</div>}
        </div>
        {media && (!imageSrc || backgroundSrc) && <div className="hidden shrink-0 sm:block">{media}</div>}
      </div>
    </header>
  );
}

/** Przycisk-link na kolorowym tle SectionHero. */
export function SectionHeroAction({ href, children }: { href: string; children: React.ReactNode }) {
  return (
    <Link
      href={href}
      className="inline-flex items-center gap-1.5 rounded-full bg-white/15 px-3.5 py-1.5 text-sm font-medium ring-1 ring-white/25 transition-colors hover:bg-white/25 focus-visible:outline-2 focus-visible:outline-current"
    >
      {children}
    </Link>
  );
}
