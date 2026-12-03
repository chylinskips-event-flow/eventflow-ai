import type { LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";
import { Card, CardContent } from "@/components/ui/card";

const TONES = {
  success: "bg-emerald-100 text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-300",
  pending: "bg-amber-100 text-amber-700 dark:bg-amber-900/40 dark:text-amber-300",
  error: "bg-destructive/10 text-destructive",
  neutral: "bg-muted text-muted-foreground",
} as const;

/** Karta wyniku zakupu (rejestracja, płatność): ikona stanu, tytuł, opis i przyciski. */
export function CheckoutResultCard({
  icon: Icon,
  tone,
  title,
  children,
  actions,
}: {
  icon: LucideIcon;
  tone: keyof typeof TONES;
  title: string;
  children?: React.ReactNode;
  actions: React.ReactNode;
}) {
  return (
    <Card className="shadow-lg">
      <CardContent className="flex flex-col items-center gap-4 py-8 text-center">
        <span className={cn("flex size-14 items-center justify-center rounded-2xl", TONES[tone])}>
          <Icon className="size-7" aria-hidden="true" />
        </span>
        <div className="flex flex-col gap-1.5">
          <h2 className="text-xl font-semibold text-balance">{title}</h2>
          {children}
        </div>
        <div className="flex w-full flex-col gap-2">{actions}</div>
      </CardContent>
    </Card>
  );
}
