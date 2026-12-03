"use client";

import { useActionState } from "react";
import { Building2 } from "lucide-react";
import { createOrganization, type OnboardingState } from "./actions";
import { signOut } from "../actions";
import { AuthShell } from "@/components/auth-shell";
import { STEPS_WITHOUT_PLAN, STEPS_WITH_PLAN, SelectedPlanNote, SignupSteps } from "@/components/signup-steps";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

const initialState: OnboardingState = { status: "idle" };

// Jedno pole: nazwa firmy lub marki. Wewnętrzny identyfikator organizacji (slug) powstaje
// automatycznie z nazwy, a e-mail do rozliczeń to adres z logowania (createOrganization).
export function OnboardingForm({
  email,
  plan = null,
}: {
  email: string;
  /** Pakiet wybrany na cenniku — zapisywany razem z organizacją. */
  plan?: { key: string; name: string; price: string } | null;
}) {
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
      <SignupSteps steps={plan ? STEPS_WITH_PLAN : STEPS_WITHOUT_PLAN} current={plan ? 2 : 1} />
      {plan && <SelectedPlanNote name={plan.name} price={plan.price} />}
      <form action={formAction} className="flex flex-col gap-4">
        {plan && <input type="hidden" name="plan" value={plan.key} />}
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
