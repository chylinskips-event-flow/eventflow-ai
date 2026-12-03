"use client";

import { useActionState, useState } from "react";
import Link from "next/link";
import { ArrowLeft, Mail, MailCheck } from "lucide-react";
import { signInWithMagicLink, type MagicLinkState } from "./actions";
import { AuthShell } from "@/components/auth-shell";
import { STEPS_WITH_PLAN, SelectedPlanNote, SignupSteps } from "@/components/signup-steps";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

const initialState: MagicLinkState = { status: "idle" };

export type LoginPlan = { key: string; name: string; price: string };

export function LoginForm({ plan = null }: { plan?: LoginPlan | null }) {
  // Nowy klucz = świeży stan akcji (powrót z ekranu „Sprawdź skrzynkę” do formularza).
  const [attempt, setAttempt] = useState(0);
  const [email, setEmail] = useState("");
  return (
    <LoginStep
      key={attempt}
      plan={plan}
      email={email}
      onEmailChange={setEmail}
      onRetry={() => setAttempt((n) => n + 1)}
    />
  );
}

function LoginStep({
  plan,
  email,
  onEmailChange,
  onRetry,
}: {
  plan: LoginPlan | null;
  email: string;
  onEmailChange: (value: string) => void;
  onRetry: () => void;
}) {
  const [state, formAction, isPending] = useActionState(signInWithMagicLink, initialState);
  const sent = state.status === "sent";

  return (
    <AuthShell
      title={sent ? "Sprawdź swoją skrzynkę" : plan ? "Załóż konto" : "Zaloguj się"}
      description={
        sent ? (
          <>
            Wysłaliśmy link logowania na <span className="break-all font-medium text-foreground">{email}</span>.
            Kliknij go na tym urządzeniu, żeby wejść do panelu.
          </>
        ) : (
          plan
            ? "Bez hasła — wyślemy Ci jednorazowy link na e-mail. Masz już konto? Ten sam link Cię zaloguje."
            : "Bez hasła — wyślemy Ci jednorazowy link na e-mail. Nie masz jeszcze konta? Założymy je przy pierwszym logowaniu."
        )
      }
      footer={
        <>
          Jesteś partnerem wydarzenia?{" "}
          <Link href="/partner/login" className="font-medium text-primary underline-offset-4 hover:underline">
            Zaloguj się do panelu partnera
          </Link>
        </>
      }
    >
      {plan && <SignupSteps steps={STEPS_WITH_PLAN} current={1} />}
      {plan && !sent && <SelectedPlanNote name={plan.name} price={plan.price} />}
      {sent ? (
        <div className="flex flex-col gap-4">
          <div className="flex items-start gap-3 rounded-2xl border bg-muted/40 p-4">
            <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
              <MailCheck className="size-5" aria-hidden="true" />
            </span>
            <p className="text-sm text-muted-foreground">
              Link działa jednorazowo. Nie widzisz wiadomości? Zajrzyj do folderu „Spam” lub „Oferty”.
            </p>
          </div>
          <Button type="button" variant="outline" onClick={onRetry} className="w-fit">
            <ArrowLeft className="size-4" aria-hidden="true" />
            Użyj innego adresu lub wyślij ponownie
          </Button>
        </div>
      ) : (
        <form action={formAction} className="flex flex-col gap-4">
          {plan && <input type="hidden" name="plan" value={plan.key} />}
          <div className="flex flex-col gap-2">
            <Label htmlFor="email">E-mail</Label>
            <div className="relative">
              <Mail
                className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground"
                aria-hidden="true"
              />
              <Input
                id="email"
                name="email"
                type="email"
                inputMode="email"
                autoComplete="email"
                placeholder="ty@firma.pl"
                value={email}
                onChange={(e) => onEmailChange(e.target.value)}
                required
                autoFocus
                className="h-11 pl-9"
                aria-invalid={state.status === "error" ? true : undefined}
                aria-describedby={state.status === "error" ? "email-error" : undefined}
              />
            </div>
          </div>
          {state.status === "error" && (
            <p id="email-error" role="alert" className="text-sm text-destructive">
              {state.message}
            </p>
          )}
          <Button type="submit" size="lg" disabled={isPending} className="h-11">
            {isPending ? "Wysyłanie..." : "Wyślij link logowania"}
          </Button>
        </form>
      )}
    </AuthShell>
  );
}
