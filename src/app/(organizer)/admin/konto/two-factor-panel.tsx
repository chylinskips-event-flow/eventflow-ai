"use client";

import { useActionState, useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Check, Copy, ShieldCheck, ShieldOff } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  confirmTotpEnrollment,
  disableTotp,
  startTotpEnrollment,
  type MfaFormState,
  type TotpEnrollment,
} from "../../mfa-actions";

const idle: MfaFormState = { status: "idle" };
type Enrollment = Extract<TotpEnrollment, { status: "ok" }>;

/** Panel 2FA: włączenie (QR + pierwszy kod) albo wyłączenie (aktualny kod). */
export function TwoFactorPanel({ enabled }: { enabled: boolean }) {
  return (
    <section className="flex flex-col gap-4 rounded-2xl border bg-card p-5 shadow-sm" aria-labelledby="two-factor-title">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="two-factor-title" className="flex items-center gap-2 text-base font-semibold">
          <ShieldCheck className="size-5 text-primary" aria-hidden="true" />
          Weryfikacja dwuetapowa (2FA)
        </h2>
        {enabled ? <Badge>Włączona</Badge> : <Badge variant="outline">Wyłączona</Badge>}
      </div>
      {enabled ? <DisableForm /> : <EnableFlow />}
    </section>
  );
}

function EnableFlow() {
  const [enrollment, setEnrollment] = useState<Enrollment | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  const start = () =>
    startTransition(async () => {
      setError(null);
      const result = await startTotpEnrollment();
      if (result.status === "ok") setEnrollment(result);
      else setError(result.message);
    });

  if (!enrollment) {
    return (
      <div className="flex flex-col gap-3">
        <p className="text-sm text-muted-foreground">
          Po włączeniu przy każdym logowaniu, oprócz linku z e-maila albo konta Google lub Microsoft, podasz 6-cyfrowy kod z
          aplikacji na telefonie (np. Google Authenticator, Microsoft Authenticator, 1Password). Ktoś, kto przejmie Twoją
          skrzynkę, nie wejdzie do panelu bez telefonu.
        </p>
        {error && (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        )}
        <Button type="button" onClick={start} disabled={isPending} className="w-fit">
          {isPending ? "Przygotowanie..." : "Włącz weryfikację dwuetapową"}
        </Button>
      </div>
    );
  }
  return <ConfirmEnrollment enrollment={enrollment} onCancel={() => setEnrollment(null)} />;
}

function ConfirmEnrollment({ enrollment, onCancel }: { enrollment: Enrollment; onCancel: () => void }) {
  const router = useRouter();
  const [state, formAction, isPending] = useActionState(confirmTotpEnrollment, idle);
  const [copied, setCopied] = useState(false);
  const error = state.status === "error" ? state.message : null;
  const groupedSecret = enrollment.secret.replace(/(.{4})/g, "$1 ").trim();

  useEffect(() => {
    if (state.status === "done") router.refresh();
  }, [state.status, router]);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(enrollment.secret);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  };

  return (
    <div className="flex flex-col gap-5">
      <ol className="flex flex-col gap-5 text-sm">
        <li className="flex flex-col gap-3">
          <span className="font-medium">1. Zeskanuj kod QR aplikacją uwierzytelniającą</span>
          <div className="flex flex-col gap-4 sm:flex-row sm:items-center">
            {/* eslint-disable-next-line @next/next/no-img-element -- kod QR jako data URL SVG z Supabase */}
            <img
              src={enrollment.qrCode}
              alt="Kod QR do dodania konta Eventro w aplikacji uwierzytelniającej"
              width={176}
              height={176}
              className="size-44 shrink-0 rounded-xl border bg-white p-2"
            />
            <div className="flex min-w-0 flex-col gap-2">
              <p className="text-muted-foreground">Nie możesz zeskanować? Wpisz w aplikacji ten klucz:</p>
              <div className="flex flex-wrap items-center gap-2">
                <code data-testid="totp-secret" data-secret={enrollment.secret} className="break-all rounded-lg bg-muted px-3 py-2 font-mono text-sm">
                  {groupedSecret}
                </code>
                <Button type="button" variant="outline" size="sm" onClick={copy}>
                  {copied ? <Check className="size-4" aria-hidden="true" /> : <Copy className="size-4" aria-hidden="true" />}
                  {copied ? "Skopiowano" : "Kopiuj"}
                </Button>
              </div>
            </div>
          </div>
        </li>
        <li className="flex flex-col gap-3">
          <Label htmlFor="enroll-code" className="font-medium">
            2. Wpisz kod, który pokazała aplikacja
          </Label>
          <form action={formAction} className="flex flex-col gap-3 sm:flex-row sm:items-start">
            <input type="hidden" name="factorId" value={enrollment.factorId} />
            <CodeInput id="enroll-code" error={error} />
            <Button type="submit" disabled={isPending} className="h-11">
              {isPending ? "Sprawdzanie..." : "Potwierdź i włącz"}
            </Button>
          </form>
          {error && (
            <p id="enroll-code-error" role="alert" className="text-destructive">
              {error}
            </p>
          )}
        </li>
      </ol>
      <Button type="button" variant="ghost" onClick={onCancel} className="w-fit text-muted-foreground">
        Anuluj
      </Button>
    </div>
  );
}

function DisableForm() {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [state, formAction, isPending] = useActionState(disableTotp, idle);
  const error = state.status === "error" ? state.message : null;

  useEffect(() => {
    if (state.status === "done") router.refresh();
  }, [state.status, router]);

  return (
    <div className="flex flex-col gap-3">
      <p className="text-sm text-muted-foreground">
        Przy każdym logowaniu prosimy o kod z aplikacji uwierzytelniającej. Zmieniasz telefon? Wyłącz weryfikację na starym
        telefonie i włącz ją ponownie na nowym.
      </p>
      {!open ? (
        <Button type="button" variant="outline" onClick={() => setOpen(true)} className="w-fit">
          <ShieldOff className="size-4" aria-hidden="true" />
          Wyłącz weryfikację dwuetapową
        </Button>
      ) : (
        <div className="flex flex-col gap-3 rounded-xl border border-destructive/30 bg-destructive/5 p-4">
          <Label htmlFor="disable-code">Podaj aktualny kod z aplikacji, żeby wyłączyć 2FA</Label>
          <form action={formAction} className="flex flex-col gap-3 sm:flex-row sm:items-start">
            <CodeInput id="disable-code" error={error} />
            <Button type="submit" variant="destructive" disabled={isPending} className="h-11">
              {isPending ? "Wyłączanie..." : "Wyłącz"}
            </Button>
            <Button type="button" variant="ghost" onClick={() => setOpen(false)} className="h-11">
              Anuluj
            </Button>
          </form>
          {error && (
            <p id="disable-code-error" role="alert" className="text-sm text-destructive">
              {error}
            </p>
          )}
        </div>
      )}
    </div>
  );
}

function CodeInput({ id, error }: { id: string; error: string | null }) {
  return (
    <Input
      id={id}
      name="code"
      inputMode="numeric"
      autoComplete="one-time-code"
      pattern="[0-9 ]{6,7}"
      maxLength={7}
      placeholder="123 456"
      required
      autoFocus
      className="h-11 font-mono tracking-[0.3em] sm:w-44"
      aria-invalid={error ? true : undefined}
      aria-describedby={error ? `${id}-error` : undefined}
    />
  );
}
