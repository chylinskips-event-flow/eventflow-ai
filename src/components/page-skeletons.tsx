import { cn } from "@/lib/utils";

// Szkielety stron pokazywane podczas przejścia (PendingContent). Odwzorowują ramy
// PageShell (panel organizatora) i SectionHero (strony uczestnika), żeby treść po
// załadowaniu nie przeskakiwała.

export function Skeleton({ className }: { className?: string }) {
  return <div aria-hidden="true" className={cn("animate-pulse rounded-md bg-muted motion-reduce:animate-none", className)} />;
}

/** Panel organizatora: nagłówek PageShell, kafelki liczb i lista. */
export function AdminPageSkeleton() {
  return (
    <div className="mx-auto flex w-full min-w-0 max-w-3xl flex-col gap-6 py-4 sm:p-6 lg:py-8">
      <div className="flex items-start gap-3">
        <Skeleton className="size-10 shrink-0 rounded-xl bg-primary/10" />
        <div className="flex flex-1 flex-col gap-2 pt-1">
          <Skeleton className="h-7 w-48 max-w-full" />
          <Skeleton className="h-4 w-80 max-w-full" />
        </div>
      </div>
      <div className="grid gap-3 sm:grid-cols-3">
        {[0, 1, 2].map((i) => (
          <div key={i} className="flex flex-col gap-3 rounded-2xl border bg-card p-4 shadow-xs">
            <Skeleton className="h-3.5 w-24" />
            <Skeleton className="h-7 w-16" />
          </div>
        ))}
      </div>
      <div className="flex flex-col divide-y overflow-hidden rounded-2xl border bg-card shadow-xs">
        {[0, 1, 2, 3, 4].map((i) => (
          <div key={i} className="flex items-center gap-3 px-4 py-3.5">
            <Skeleton className="size-9 shrink-0 rounded-xl" />
            <div className="flex flex-1 flex-col gap-2">
              <Skeleton className={cn("h-4", i % 2 ? "w-40" : "w-56", "max-w-full")} />
              <Skeleton className="h-3 w-32 max-w-full" />
            </div>
            <Skeleton className="h-6 w-16 shrink-0 rounded-full max-sm:hidden" />
          </div>
        ))}
      </div>
    </div>
  );
}

/** Strona uczestnika: kolorowy nagłówek sekcji, filtry i karty. */
export function ParticipantPageSkeleton() {
  return (
    <div className="mx-auto flex w-full max-w-2xl flex-col gap-5 p-4 pb-8">
      <div className="flex min-h-44 flex-col justify-end gap-3 rounded-3xl bg-primary p-6 shadow-sm">
        <Skeleton className="h-3.5 w-28 bg-primary-foreground/25" />
        <Skeleton className="h-7 w-64 max-w-full bg-primary-foreground/30" />
        <Skeleton className="h-4 w-72 max-w-full bg-primary-foreground/20" />
      </div>
      <div className="flex gap-2">
        {["w-20", "w-24", "w-16"].map((w) => (
          <Skeleton key={w} className={cn("h-8 rounded-full", w)} />
        ))}
      </div>
      {[0, 1, 2].map((i) => (
        <div key={i} className="flex gap-4 rounded-2xl border bg-card p-4 shadow-xs">
          <Skeleton className="size-12 shrink-0 rounded-xl bg-primary/10" />
          <div className="flex flex-1 flex-col gap-2 pt-0.5">
            <Skeleton className="h-3.5 w-24" />
            <Skeleton className={cn("h-5", i === 1 ? "w-40" : "w-56", "max-w-full")} />
            <Skeleton className="h-3.5 w-full" />
          </div>
        </div>
      ))}
    </div>
  );
}
