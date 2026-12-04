import type { LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";

/**
 * Wspólne klocki wnętrz panelu organizatora: opis zakładki (zamiast tytułu karty, który
 * powtarza nazwę zakładki), karta formularza dodawania i pusty stan z ikoną.
 */
export function SectionIntro({ children, className }: { children: React.ReactNode; className?: string }) {
  return <p className={cn("max-w-prose text-sm text-muted-foreground", className)}>{children}</p>;
}

export function FormCard({
  title,
  children,
  className,
}: {
  title?: string;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("flex flex-col gap-3 rounded-2xl border bg-card p-4 shadow-xs sm:p-5", className)}>
      {title && <h2 className="text-base font-semibold">{title}</h2>}
      {children}
    </div>
  );
}

export function EmptyList({
  icon: Icon,
  title,
  text,
  children,
}: {
  icon: LucideIcon;
  title: string;
  text?: React.ReactNode;
  /** Opcjonalny przycisk pod opisem. */
  children?: React.ReactNode;
}) {
  return (
    <div className="flex flex-col items-center gap-2 rounded-2xl border border-dashed px-6 py-8 text-center">
      <span className="flex size-10 items-center justify-center rounded-xl bg-primary/10 text-primary">
        <Icon className="size-5" aria-hidden="true" />
      </span>
      <p className="text-sm font-medium">{title}</p>
      {text && <p className="max-w-sm text-xs text-muted-foreground">{text}</p>}
      {children && <div className="mt-2">{children}</div>}
    </div>
  );
}

/** Kafelek liczby w podsumowaniu sekcji. */
export function StatTile({
  icon: Icon,
  label,
  value,
  hint,
}: {
  icon: LucideIcon;
  label: string;
  value: React.ReactNode;
  hint?: React.ReactNode;
}) {
  return (
    <div className="flex items-center gap-3 rounded-2xl border bg-card p-3 shadow-xs sm:p-4">
      <span className="hidden size-10 shrink-0 sm:flex items-center justify-center rounded-xl bg-primary/10 text-primary">
        <Icon className="size-5" aria-hidden="true" />
      </span>
      <div className="min-w-0">
        <p className="text-xs leading-tight text-muted-foreground sm:truncate">{label}</p>
        <p className="text-lg leading-tight font-semibold tabular-nums">{value}</p>
        {hint && <p className="truncate text-xs text-muted-foreground">{hint}</p>}
      </div>
    </div>
  );
}
