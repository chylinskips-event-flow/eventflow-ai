"use client";

import { useActionState } from "react";
import { ShieldCheck } from "lucide-react";
import { AuthShell } from "@/components/auth-shell";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { signOut } from "../../actions";
import { verifyLoginCode, type MfaFormState } from "../../mfa-actions";

const initialState: MfaFormState = { status: "idle" };

export function SecondFactorForm({ next, email }: { next: string; email: string | null }) {
  const [state, formAction, isPending] = useActionState(verifyLoginCode, initialState);
  const error = state.status === "error" ? state.message : null;

  return (
    <AuthShell
      title="Kod z aplikacji"
      description={
        <>
          Twoje konto{email ? <> <span className="break-all font-medium text-foreground">{email}</span></> : null} ma
          włączoną weryfikację dwuetapową. Wpisz 6-cyfrowy kod z aplikacji uwierzytelniającej.
        </>
      }
      footer={
        <>
          Nie masz dostępu do aplikacji? Napisz na{" "}
          <a href="mailto:kontakt@eventro.pl" className="font-medium text-primary underline-offset-4 hover:underline">
            kontakt@eventro.pl
          </a>{" "}
          z adresu konta.
        </>
      }
    >
      <div className="flex flex-col gap-5">
        <form action={formAction} className="flex flex-col gap-4">
          <input type="hidden" name="next" value={next} />
          <div className="flex flex-col gap-2">
            <Label htmlFor="code">Kod weryfikacyjny</Label>
            <div className="relative">
              <ShieldCheck
                className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground"
                aria-hidden="true"
              />
              <Input
                id="code"
                name="code"
                inputMode="numeric"
                autoComplete="one-time-code"
                pattern="[0-9 ]{6,7}"
                maxLength={7}
                placeholder="123 456"
                required
                autoFocus
                className="h-11 pl-9 font-mono tracking-[0.3em]"
                aria-invalid={error ? true : undefined}
                aria-describedby={error ? "code-error" : undefined}
              />
            </div>
          </div>
          {error && (
            <p id="code-error" role="alert" className="text-sm text-destructive">
              {error}
            </p>
          )}
          <Button type="submit" size="lg" disabled={isPending} className="h-11">
            {isPending ? "Sprawdzanie..." : "Potwierdź i przejdź dalej"}
          </Button>
        </form>
        <form action={signOut}>
          <Button type="submit" variant="ghost" className="w-full text-muted-foreground">
            Wyloguj się i użyj innego konta
          </Button>
        </form>
      </div>
    </AuthShell>
  );
}
