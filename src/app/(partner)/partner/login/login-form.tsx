"use client";

import { useActionState, useState } from "react";
import Link from "next/link";
import { ArrowLeft, Mail, MailCheck, TriangleAlert } from "lucide-react";
import { AuthShell } from "@/components/auth-shell";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { sendPartnerLoginLink, type PartnerLoginState } from "../actions";

const initial: PartnerLoginState = { status: "idle" };

export function PartnerLoginForm({ defaultEmail, notice }: { defaultEmail?: string; notice?: string }) {
  // Nowy klucz = świeży stan akcji (powrót z ekranu „Sprawdź skrzynkę” do formularza).
  const [attempt, setAttempt] = useState(0);
  const [email, setEmail] = useState(defaultEmail ?? "");
  return (
    <PartnerLoginStep
      key={attempt}
      email={email}
      onEmailChange={setEmail}
      // Komunikat o nieudanym linku dotyczy pierwszej próby — po „wyślij ponownie” znika.
      notice={attempt === 0 ? notice : undefined}
      onRetry={() => setAttempt((n) => n + 1)}
    />
  );
}

function PartnerLoginStep({
  email,
  onEmailChange,
  notice,
  onRetry,
}: {
  email: string;
  onEmailChange: (value: string) => void;
  notice?: string;
  onRetry: () => void;
}) {
  const [state, formAction, isPending] = useActionState(sendPartnerLoginLink, initial);
  const sent = state.status === "sent";

  return (
    <AuthShell
      variant="partner"
      eyebrow="Panel partnera"
      title={sent ? "Sprawdź swoją skrzynkę" : "Zaloguj się"}
      description={
        sent
          ? "Jeśli ten adres ma dostęp do panelu partnera, za chwilę dostaniesz e-mail z linkiem logowania. Otwórz go w tej samej przeglądarce."
          : "Bez hasła — wyślemy jednorazowy link na adres, na który organizator wysłał Ci zaproszenie."
      }
      footer={
        <>
          Jesteś organizatorem?{" "}
          <Link href="/login" className="font-medium text-primary underline-offset-4 hover:underline">
            Zaloguj się tutaj
          </Link>
        </>
      }
    >
      {sent ? (
        <div className="flex flex-col gap-4">
          <div className="flex items-start gap-3 rounded-2xl border bg-muted/40 p-4">
            <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
              <MailCheck className="size-5" aria-hidden="true" />
            </span>
            <p className="text-sm text-muted-foreground">
              Wysłane na <span className="break-all font-medium text-foreground">{email}</span>. Nie widzisz
              wiadomości? Zajrzyj do folderu „Spam” lub „Oferty”.
            </p>
          </div>
          <Button type="button" variant="outline" onClick={onRetry} className="w-fit">
            <ArrowLeft className="size-4" aria-hidden="true" />
            Użyj innego adresu lub wyślij ponownie
          </Button>
        </div>
      ) : (
        <div className="flex flex-col gap-4">
          {notice && (
            <p
              role="alert"
              className="flex items-start gap-2.5 rounded-2xl border border-amber-300 bg-amber-50 p-4 text-sm text-amber-900 dark:border-amber-800 dark:bg-amber-950 dark:text-amber-100"
            >
              <TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
              {notice}
            </p>
          )}
          <form action={formAction} className="flex flex-col gap-4">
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
              {isPending ? "Wysyłanie…" : "Wyślij link logowania"}
            </Button>
          </form>
        </div>
      )}
    </AuthShell>
  );
}
