import type { LucideIcon } from "lucide-react";

/** Karta kroku importu: numer, ikona i tytuł — dwa kroki (dodaj gości → wyślij bilety). */
export function StepCard({
  step,
  icon: Icon,
  title,
  aside,
  children,
}: {
  step: number;
  icon: LucideIcon;
  title: React.ReactNode;
  aside?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <section className="flex flex-col gap-4 rounded-2xl border bg-card p-4 shadow-sm sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-3">
          <span className="relative flex size-9 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
            <Icon className="size-4" aria-hidden="true" />
            <span
              aria-hidden="true"
              className="absolute -top-1.5 -right-1.5 flex size-4 items-center justify-center rounded-full bg-primary text-[10px] font-bold text-primary-foreground"
            >
              {step}
            </span>
          </span>
          <h2 className="text-base font-semibold">
            <span className="sr-only">Krok {step}: </span>
            {title}
          </h2>
        </div>
        {aside}
      </div>
      {children}
    </section>
  );
}
