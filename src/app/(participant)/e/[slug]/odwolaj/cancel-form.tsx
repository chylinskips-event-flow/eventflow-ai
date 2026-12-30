"use client";

import Link from "next/link";
import { useActionState } from "react";
import { Button } from "@/components/ui/button";
import type { CancellationOutcome } from "@/lib/no-show-core";
import { cn } from "@/lib/utils";
import { cancelMyRegistration, type CancelState } from "./actions";

/** Skutek odwołania i przycisk potwierdzenia. Odwołuje dopiero wysłanie formularza. */
export function CancelForm({
  slug,
  registrationId,
  outcome: initialOutcome,
  backHref,
}: {
  slug: string;
  registrationId: string;
  outcome: CancellationOutcome;
  /** null = osoba bez sesji (oczekuje na zatwierdzenie), nie ma panelu do powrotu. */
  backHref: string | null;
}) {
  const [state, action, pending] = useActionState<CancelState, FormData>(cancelMyRegistration.bind(null, slug), {
    message: null,
  });
  const outcome = state.outcome ?? initialOutcome;
  const late = outcome.kind === "late";

  return (
    <form action={action} className="flex flex-col gap-4">
      <input type="hidden" name="registration" value={registrationId} />
      <input type="hidden" name="outcome" value={outcome.kind} />
      {state.message && (
        <p role="alert" className="text-sm font-medium text-destructive">
          {state.message}
        </p>
      )}
      <div
        className={cn(
          "rounded-lg border p-4 text-sm",
          late ? "border-amber-300 bg-amber-50 text-amber-950" : "border-emerald-300 bg-emerald-50 text-emerald-950",
        )}
      >
        <p className="font-semibold">{late ? "Uwaga: odwołujesz po terminie" : "Odwołanie jest bezpłatne"}</p>
        {outcome.kind !== "no_fee" && <p className="mt-1">{outcome.text}</p>}
      </div>
      <p className="text-sm text-muted-foreground">
        Po odwołaniu bilet i kod QR przestaną działać. Potwierdzenie wyślemy mailem.
      </p>
      <div className="flex flex-col gap-2">
        <Button type="submit" variant="destructive" className="min-h-11 w-full" disabled={pending}>
          {pending ? "Odwoływanie..." : late ? "Odwołaj po terminie" : "Odwołaj rezerwację"}
        </Button>
        {backHref && (
          <Button asChild variant="outline" className="min-h-11 w-full">
            <Link href={backHref}>Nie odwołuj, wróć do panelu</Link>
          </Button>
        )}
      </div>
    </form>
  );
}
