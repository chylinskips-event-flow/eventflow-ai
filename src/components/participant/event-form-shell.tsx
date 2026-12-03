import Link from "next/link";
import { ArrowLeft, Calendar, MapPin } from "lucide-react";
import { formatDateTimeRange } from "@/lib/format";
import { cn } from "@/lib/utils";
import { HeroBackdrop } from "./hero-backdrop";

type ShellEvent = {
  name: string;
  logo_url: string | null;
  starts_at: string | null;
  ends_at: string | null;
  timezone: string | null;
  location: string | null;
};

/**
 * Ekrany uczestnika poza stroną wydarzenia (rejestracja, bilet, „Wejdź ponownie”, powitanie):
 * nagłówek w kolorze organizatora z logo i danymi wydarzenia, pod nim karta z treścią.
 * `event = null` — bez danych wydarzenia (np. szkic, którego nazwy nie pokazujemy).
 */
export function EventFormShell({
  event,
  eyebrow,
  title,
  backHref,
  width = "lg",
  children,
}: {
  event: ShellEvent | null;
  eyebrow?: string;
  title: string;
  backHref?: string;
  width?: "sm" | "lg";
  children: React.ReactNode;
}) {
  const maxW = width === "sm" ? "max-w-md" : "max-w-2xl";
  return (
    <main className="flex min-h-screen flex-col">
      <header className="relative overflow-hidden bg-primary text-primary-foreground">
        <HeroBackdrop />
        <div className={cn("relative mx-auto flex w-full flex-col gap-4 px-4 pt-6 pb-24 md:pt-10 md:pb-28", maxW)}>
          {backHref && (
            <Link
              href={backHref}
              className="inline-flex min-h-11 w-fit items-center gap-1.5 text-sm font-medium text-primary-foreground/85 hover:text-primary-foreground"
            >
              <ArrowLeft className="size-4" aria-hidden="true" />
              Strona wydarzenia
            </Link>
          )}
          {event?.logo_url && (
            <span className="w-fit rounded-lg bg-white px-3 py-2 shadow-sm">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={event.logo_url}
                alt={`Logo ${event.name}`}
                className="h-9 w-auto max-w-[160px] object-contain object-left"
              />
            </span>
          )}
          <div className="flex flex-col gap-2">
            {eyebrow && (
              <p className="text-xs font-semibold uppercase tracking-[0.18em] text-primary-foreground/80">
                {eyebrow}
              </p>
            )}
            <h1 className="text-balance text-3xl font-bold leading-tight tracking-tight md:text-4xl">{title}</h1>
            {event && (event.starts_at || event.location) && (
              <ul className="flex flex-col gap-1 text-sm text-primary-foreground/85 sm:flex-row sm:flex-wrap sm:gap-x-5">
                {event.starts_at && (
                  <li className="inline-flex items-center gap-2">
                    <Calendar className="size-4 shrink-0" aria-hidden="true" />
                    {formatDateTimeRange(event.starts_at, event.ends_at, event.timezone)}
                  </li>
                )}
                {event.location && (
                  <li className="inline-flex items-center gap-2">
                    <MapPin className="size-4 shrink-0" aria-hidden="true" />
                    {event.location}
                  </li>
                )}
              </ul>
            )}
          </div>
        </div>
      </header>
      <div className={cn("relative z-10 mx-auto -mt-16 flex w-full flex-col gap-4 px-4 pb-12", maxW)}>
        {children}
      </div>
    </main>
  );
}
