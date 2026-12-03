import Link from "next/link";
import { Check, Package } from "lucide-react";
import { cn } from "@/lib/utils";

/** Pasek postępu zakładania konta. Z cennika: Pakiet → Konto → Organizacja → Wydarzenie. */
export function SignupSteps({ steps, current }: { steps: string[]; current: number }) {
  return (
    <ol className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs" aria-label="Kroki zakładania konta">
      {steps.map((label, i) => {
        const done = i < current;
        const active = i === current;
        return (
          <li key={label} className="flex items-center gap-2" aria-current={active ? "step" : undefined}>
            <span
              className={cn(
                "flex size-6 shrink-0 items-center justify-center rounded-full text-[11px] font-semibold",
                done
                  ? "bg-primary text-primary-foreground"
                  : active
                    ? "bg-primary/10 text-primary ring-1 ring-primary"
                    : "bg-muted text-muted-foreground",
              )}
            >
              {done ? <Check className="size-3.5" aria-label="zrobione" /> : i + 1}
            </span>
            <span
              className={cn(
                "whitespace-nowrap",
                active
                  ? "font-medium text-foreground"
                  : // Cztery kroki nie mieszczą się w formularzu — widać tylko nazwę bieżącego.
                    steps.length > 3
                    ? "sr-only"
                    : "text-muted-foreground max-sm:sr-only",
              )}
            >
              {label}
            </span>
            {i < steps.length - 1 && <span className="h-px w-4 bg-border sm:w-6" aria-hidden="true" />}
          </li>
        );
      })}
    </ol>
  );
}

export const STEPS_WITH_PLAN = ["Pakiet", "Konto", "Organizacja", "Wydarzenie"];
export const STEPS_WITHOUT_PLAN = ["Konto", "Organizacja", "Wydarzenie"];

/** Wybrany na cenniku pakiet — z linkiem do zmiany. */
export function SelectedPlanNote({ name, price }: { name: string; price: string }) {
  return (
    <div className="flex items-center gap-3 rounded-2xl border bg-muted/40 p-3 text-sm">
      <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
        <Package className="size-4" aria-hidden="true" />
      </span>
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="font-medium">Pakiet {name}</span>
        <span className="text-xs text-muted-foreground">{price}</span>
      </span>
      <Link href="/cennik#pakiety" className="shrink-0 text-sm font-medium text-primary underline-offset-4 hover:underline">
        Zmień
      </Link>
    </div>
  );
}
