import type { LucideIcon } from "lucide-react";
import { Link2Off } from "lucide-react";
import { HeroBackdrop } from "./hero-backdrop";

/**
 * Strony obsługi otwierane z linku (recepcja, wydawanie posiłku, wejście do strefy):
 * wąski pasek w kolorze organizatora z rodzajem stanowiska, nazwą wydarzenia i tytułem.
 * Panel pod spodem ma przyklejony licznik, więc nagłówek jest celowo niski.
 */
export function StaffHeader({
  icon: Icon,
  kind,
  eventName,
  title,
}: {
  icon: LucideIcon;
  kind: string;
  eventName?: string;
  title: string;
}) {
  return (
    <header className="relative overflow-hidden bg-primary text-primary-foreground">
      <HeroBackdrop />
      <div className="relative mx-auto flex w-full max-w-2xl items-center gap-3 px-4 py-4">
        <span className="flex size-11 shrink-0 items-center justify-center rounded-xl bg-white/15">
          <Icon className="size-5" aria-hidden="true" />
        </span>
        <div className="flex min-w-0 flex-col">
          <p className="truncate text-xs font-semibold uppercase tracking-[0.14em] text-primary-foreground/80">
            {eventName ? `${kind} · ${eventName}` : kind}
          </p>
          <h1 className="truncate text-lg font-semibold leading-tight">{title}</h1>
        </div>
      </div>
    </header>
  );
}

/** Wyłączony lub nieznany link obsługi — bez danych wydarzenia (token mógł zostać odwołany). */
export function StaffLinkInactive({ message }: { message: string }) {
  return (
    <main className="flex min-h-[70vh] flex-col items-center justify-center p-4">
      <div className="flex w-full max-w-sm flex-col items-center gap-3 rounded-2xl border bg-card p-8 text-center shadow-sm">
        <span className="flex size-12 items-center justify-center rounded-2xl bg-muted text-muted-foreground">
          <Link2Off className="size-6" aria-hidden="true" />
        </span>
        <div className="flex flex-col gap-1">
          <p className="font-semibold">Link nieaktywny</p>
          <p className="text-sm text-muted-foreground">{message}</p>
        </div>
        <p className="text-xs text-muted-foreground">Poproś organizatora o nowy link do stanowiska.</p>
      </div>
    </main>
  );
}
