"use client";

import { startTransition, useActionState } from "react";
import Link from "next/link";
import { CheckCircle2, Send } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { INQUIRY_ATTENDEES, INQUIRY_EVENTS, INQUIRY_NEEDS } from "@/lib/sales-inquiry";
import { cn } from "@/lib/utils";
import { submitInquiry, type InquiryState } from "./actions";

const SELECT =
  "h-10 w-full rounded-md border bg-background px-3 text-sm shadow-xs focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none";

/**
 * Formularz zapytania. Wysyłka przez onSubmit (nie atrybut action), żeby po błędzie walidacji
 * React nie czyścił wpisanych pól.
 */
export function InquiryForm({ plan, defaultEmail }: { plan: string | null; defaultEmail?: string | null }) {
  const [state, formAction, pending] = useActionState<InquiryState, FormData>(submitInquiry, { status: "idle" });

  if (state.status === "success") {
    return (
      <div role="status" className="flex flex-col items-start gap-3 rounded-2xl border bg-card p-6 shadow-sm">
        <CheckCircle2 className="size-8 text-emerald-600" aria-hidden="true" />
        <h2 className="text-xl font-semibold">Dziękujemy, zapytanie zostało wysłane</h2>
        <p className="text-sm text-muted-foreground">
          Odpowiemy na adres <strong className="font-medium text-foreground">{state.email}</strong>.
        </p>
        <Button asChild variant="outline">
          <Link href="/cennik">Wróć do cennika</Link>
        </Button>
      </div>
    );
  }

  const errorFor = (field: string) => (state.status === "error" && state.field === field ? state.message : null);

  return (
    <form
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        const data = new FormData(e.currentTarget);
        startTransition(() => formAction(data));
      }}
      className="flex flex-col gap-5 rounded-2xl border bg-card p-5 shadow-sm sm:p-6"
      aria-describedby={state.status === "error" ? "inquiry-error" : undefined}
    >
      {plan && <input type="hidden" name="plan" value={plan} />}
      {/* Pułapka na boty — niewidoczna i pomijana przez czytniki ekranu. */}
      <div aria-hidden="true" className="absolute -left-[9999px] h-0 overflow-hidden">
        <label>
          Strona www
          <input type="text" name="website" tabIndex={-1} autoComplete="off" />
        </label>
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <Field id="name" label="Imię i nazwisko" required error={errorFor("name")}>
          <Input id="name" name="name" autoComplete="name" required maxLength={120} aria-invalid={!!errorFor("name")} />
        </Field>
        <Field id="email" label="E-mail służbowy" required error={errorFor("email")}>
          <Input
            id="email"
            name="email"
            type="email"
            autoComplete="email"
            required
            maxLength={200}
            defaultValue={defaultEmail ?? undefined}
            aria-invalid={!!errorFor("email")}
          />
        </Field>
        <Field id="company" label="Firma lub organizacja" required error={errorFor("company")}>
          <Input id="company" name="company" autoComplete="organization" required maxLength={200} aria-invalid={!!errorFor("company")} />
        </Field>
        <Field id="phone" label="Telefon (opcjonalnie)">
          <Input id="phone" name="phone" type="tel" autoComplete="tel" maxLength={40} />
        </Field>
        <Field id="attendees" label="Uczestników na wydarzenie">
          <select id="attendees" name="attendees" defaultValue="" className={SELECT}>
            <option value="">— wybierz —</option>
            {INQUIRY_ATTENDEES.map((v) => (
              <option key={v} value={v}>
                {v}
              </option>
            ))}
          </select>
        </Field>
        <Field id="events_per_year" label="Wydarzeń w roku">
          <select id="events_per_year" name="events_per_year" defaultValue="" className={SELECT}>
            <option value="">— wybierz —</option>
            {INQUIRY_EVENTS.map((v) => (
              <option key={v} value={v}>
                {v}
              </option>
            ))}
          </select>
        </Field>
      </div>

      <fieldset className="flex flex-col gap-3">
        <legend className="mb-1 text-sm font-medium">Czego potrzebujesz? (opcjonalnie)</legend>
        <div className="grid gap-x-6 gap-y-3 sm:grid-cols-2">
          {INQUIRY_NEEDS.map((n) => (
            <label key={n.value} className="flex items-center gap-2.5 text-sm">
              <Checkbox name="needs" value={n.value} />
              {n.label}
            </label>
          ))}
        </div>
      </fieldset>

      <Field id="message" label="Wiadomość (opcjonalnie)">
        <Textarea id="message" name="message" rows={4} maxLength={3000} placeholder="Opisz krótko wydarzenie i termin." />
      </Field>

      <div className="flex flex-col gap-1.5">
        <label className="flex items-start gap-2.5 text-sm">
          <Checkbox name="consent" required aria-invalid={!!errorFor("consent")} className="mt-0.5" />
          <span>
            Zgadzam się na kontakt w sprawie tego zapytania. Szczegóły w{" "}
            <Link href="/privacy#formularz-kontaktowy" className="font-medium underline underline-offset-4">
              polityce prywatności
            </Link>
            .
          </span>
        </label>
        {errorFor("consent") && <p className="text-sm text-destructive">{errorFor("consent")}</p>}
      </div>

      {state.status === "error" && !state.field && (
        <p id="inquiry-error" role="alert" className="rounded-xl border border-destructive/40 bg-destructive/5 p-3 text-sm text-destructive">
          {state.message}
        </p>
      )}
      {state.status === "error" && state.field && (
        <p id="inquiry-error" role="alert" className="sr-only">
          {state.message}
        </p>
      )}

      <Button type="submit" size="lg" disabled={pending} className="w-full sm:w-fit">
        <Send className="size-4" aria-hidden="true" />
        {pending ? "Wysyłanie…" : "Wyślij zapytanie"}
      </Button>
    </form>
  );
}

function Field({
  id,
  label,
  required,
  error,
  children,
}: {
  id: string;
  label: string;
  required?: boolean;
  error?: string | null;
  children: React.ReactNode;
}) {
  return (
    <div className="flex flex-col gap-2">
      <Label htmlFor={id}>
        {label}
        {required && (
          <span aria-hidden="true" className="text-destructive">
            *
          </span>
        )}
      </Label>
      {children}
      {error && <p className={cn("text-sm text-destructive")}>{error}</p>}
    </div>
  );
}
