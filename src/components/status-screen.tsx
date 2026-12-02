import type { LucideIcon } from "lucide-react";
import { Logo } from "@/components/logo";
import { cn } from "@/lib/utils";

const TONES = {
  neutral: "bg-muted text-muted-foreground",
  primary: "bg-primary/10 text-primary",
  warning: "bg-amber-100 text-amber-700 dark:bg-amber-900/40 dark:text-amber-300",
  danger: "bg-destructive/10 text-destructive",
} as const;

/**
 * Pełnoekranowy komunikat (404, nieaktywny link, brak dostępu, zawieszone konto):
 * logo, karta z ikoną stanu, tytuł, opis i przyciski.
 */
export function StatusScreen({
  icon: Icon,
  tone = "neutral",
  title,
  eyebrow,
  children,
  actions,
  note,
  showLogo = true,
}: {
  icon: LucideIcon;
  tone?: keyof typeof TONES;
  title: string;
  /** Kontekst nad tytułem, np. „DataHub · Łódź Tech Forum”. */
  eyebrow?: string;
  children?: React.ReactNode;
  actions?: React.ReactNode;
  /** Drobny dopisek pod przyciskami. */
  note?: React.ReactNode;
  showLogo?: boolean;
}) {
  return (
    <main className="relative isolate flex min-h-screen flex-col items-center justify-center gap-8 overflow-hidden px-4 py-12">
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 -z-10"
        style={{
          background:
            "radial-gradient(50% 40% at 50% 0%, color-mix(in oklab, var(--primary) 10%, transparent), transparent 70%)",
        }}
      />
      {showLogo && <Logo variant="adaptive" />}
      <div className="flex w-full max-w-md flex-col items-center gap-5 rounded-3xl border bg-card p-8 text-center shadow-lg shadow-black/5">
        <span className={cn("flex size-14 items-center justify-center rounded-2xl", TONES[tone])}>
          <Icon className="size-7" aria-hidden="true" />
        </span>
        <div className="flex flex-col gap-2">
          {eyebrow && <p className="text-xs font-medium text-muted-foreground">{eyebrow}</p>}
          <h1 className="text-xl font-semibold text-balance">{title}</h1>
          {children && <div className="flex flex-col gap-3 text-sm text-muted-foreground">{children}</div>}
        </div>
        {actions && <div className="flex w-full flex-col items-stretch gap-2">{actions}</div>}
        {note && <div className="text-xs text-muted-foreground">{note}</div>}
      </div>
    </main>
  );
}
