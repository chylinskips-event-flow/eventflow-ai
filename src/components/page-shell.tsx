import Link from "next/link";
import { ChevronLeft, type LucideIcon } from "lucide-react";

/**
 * Wspólna rama ekranu panelu organizatora: ta sama szerokość (max-w-3xl) i marginesy,
 * „Wróć” zawsze nad tytułem w tym samym miejscu, akcje po prawej od tytułu.
 * `wide` (max-w-5xl) — dla ekranów z szerokimi tabelami (np. Bilety).
 */
export function PageShell({
  back,
  title,
  badge,
  description,
  actions,
  icon: Icon,
  wide,
  children,
}: {
  back?: { href: string; label: string };
  title: React.ReactNode;
  badge?: React.ReactNode;
  description?: React.ReactNode;
  actions?: React.ReactNode;
  /** Ikona sekcji (ta sama co w menu bocznym) — w kafelku obok tytułu. */
  icon?: LucideIcon;
  wide?: boolean;
  children: React.ReactNode;
}) {
  return (
    <main className={`mx-auto flex w-full min-w-0 ${wide ? "max-w-5xl" : "max-w-3xl"} flex-col gap-6 py-4 sm:p-6 lg:py-8`}>
      <div className="flex flex-col gap-3">
        {back && (
          <Link
            href={back.href}
            className="inline-flex w-fit items-center gap-1 rounded-md text-sm text-muted-foreground transition-colors hover:text-foreground"
          >
            <ChevronLeft className="size-4" aria-hidden="true" />
            {back.label}
          </Link>
        )}
        <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-3">
          <div className="flex min-w-0 items-start gap-3">
            {Icon && (
              <span className="mt-0.5 flex size-10 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
                <Icon className="size-5" aria-hidden="true" />
              </span>
            )}
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="text-2xl font-bold tracking-tight">{title}</h1>
                {badge}
              </div>
              {description && <div className="mt-1 max-w-prose text-sm text-muted-foreground">{description}</div>}
            </div>
          </div>
          {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
        </div>
      </div>
      {children}
    </main>
  );
}
