"use client";

import { useActionState } from "react";
import { Building2, Check } from "lucide-react";
import { createOrganization, type OnboardingState } from "./actions";
import { signOut } from "../actions";
import { AuthShell } from "@/components/auth-shell";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

const initialState: OnboardingState = { status: "idle" };

const STEPS = ["Konto", "Organizacja", "Wydarzenie"];

/** Pasek postępu zakładania konta: konto (gotowe) → organizacja (teraz) → wydarzenie. */
function OnboardingSteps({ current }: { current: number }) {
  return (
    <ol className="flex items-center gap-2 text-xs" aria-label="Kroki zakładania konta">
      {STEPS.map((label, i) => {
        const done = i < current;
        const active = i === current;
        return (
          <li key={label} className="flex items-center gap-2" aria-current={active ? "step" : undefined}>
            <span
              className={`flex size-6 shrink-0 items-center justify-center rounded-full text-[11px] font-semibold ${
                done
                  ? "bg-primary text-primary-foreground"
                  : active
                    ? "bg-primary/10 text-primary ring-1 ring-primary"
                    : "bg-muted text-muted-foreground"
              }`}
            >
              {done ? <Check className="size-3.5" aria-label="zrobione" /> : i + 1}
            </span>
            <span className={`whitespace-nowrap ${active ? "font-medium text-foreground" : "text-muted-foreground max-sm:sr-only"}`}>
              {label}
            </span>
            {i < STEPS.length - 1 && <span className="h-px w-4 bg-border sm:w-6" aria-hidden="true" />}
          </li>
        );
      })}
    </ol>
  );
}

// Jedno pole: nazwa firmy lub marki. Wewnętrzny identyfikator organizacji (slug) powstaje
// automatycznie z nazwy, a e-mail do rozliczeń to adres z logowania (createOrganization).
export function OnboardingForm({ email }: { email: string }) {
  const [state, formAction, isPending] = useActionState(createOrganization, initialState);

  return (
    <AuthShell
      title="Skonfiguruj swoją organizację"
      description="Ta nazwa będzie widoczna dla uczestników i partnerów Twoich wydarzeń. Zmienisz ją później w ustawieniach."
      footer={
        email ? (
          <form action={signOut}>
            Zalogowano jako <span className="break-all font-medium text-foreground">{email}</span>.{" "}
            <button type="submit" className="font-medium text-primary underline-offset-4 hover:underline">
              To nie Ty? Wyloguj się
            </button>
          </form>
        ) : null
      }
    >
      <OnboardingSteps current={1} />
      <form action={formAction} className="flex flex-col gap-4">
        <div className="flex flex-col gap-2">
          <Label htmlFor="name">Nazwa Twojej firmy lub marki</Label>
          <div className="relative">
            <Building2
              className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground"
              aria-hidden="true"
            />
            <Input
              id="name"
              name="name"
              placeholder="np. Next Stop"
              maxLength={200}
              autoComplete="organization"
              required
              autoFocus
              className="h-11 pl-9"
              aria-invalid={state.status === "error" ? true : undefined}
              aria-describedby="name-hint"
            />
          </div>
          {email && (
            <p id="name-hint" className="text-xs text-muted-foreground">
              Sprawy rozliczeń będą trafiać na adres, którym się logujesz.
            </p>
          )}
        </div>
        {state.status === "error" && (
          <p role="alert" className="text-sm text-destructive">
            {state.message}
          </p>
        )}
        <Button type="submit" size="lg" disabled={isPending} className="h-11">
          {isPending ? "Zapisywanie..." : "Utwórz organizację"}
        </Button>
      </form>
    </AuthShell>
  );
}
