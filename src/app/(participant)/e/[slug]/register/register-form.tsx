"use client";

import { Fragment, startTransition, useActionState, useState, type ReactNode } from "react";
import { ChevronDown } from "lucide-react";
import { registerAttendee, type RegisterAttendeeState } from "./actions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { GOAL_OPTIONS, NO_GOAL_VALUE } from "@/lib/attendee-options";
import { cn } from "@/lib/utils";
import { OPTIONAL_ATTENDEE_FIELDS, type AttendeeField } from "@/lib/attendee-fields";

const initialState: RegisterAttendeeState = { status: "idle" };

/**
 * Formularz w przeglądarce dostaje tylko potrzebne pola wydarzenia — nigdy cały rekord
 * (events ma kolumny-sekrety, np. reception_token, które nie mogą trafić do strony publicznej).
 */
export type RegisterFormEvent = {
  id: string;
  slug: string;
  name: string;
  requiredFields: AttendeeField[];
};

/** W ramce pola idą parami, więc zainteresowania (cała szerokość) są na końcu. */
const EMBED_FIELD_ORDER: AttendeeField[] = ["company", "job_title", "industry", "goal", "interests"];

export function RegisterForm({
  event,
  interestOptions,
  title = "Dane uczestnika",
  embed = false,
}: {
  event: RegisterFormEvent;
  interestOptions: string[];
  /** Formularz osadzony na stronie organizatora (po zapisie podziękowanie w ramce). */
  embed?: boolean;
  /** Tytuł karty (na stronie wydarzenia obok tekstu: np. „Poproś o zaproszenie”). */
  title?: string;
}) {
  const action = registerAttendee.bind(null, event.id, event.slug);
  const required = event.requiredFields;
  const mark = (f: AttendeeField) => (required.includes(f) ? " *" : " (opcjonalnie)");
  const [state, formAction, isPending] = useActionState(action, initialState);

  const [firstName, setFirstName] = useState("");
  // Kontrolowane — po błędzie z serwera formularz się resetuje, a zgody mają zostać zaznaczone.
  const [gdprConsent, setGdprConsent] = useState(false);
  const [marketingConsent, setMarketingConsent] = useState(false);
  const [lastName, setLastName] = useState("");
  const [email, setEmail] = useState("");
  const [company, setCompany] = useState("");
  const [jobTitle, setJobTitle] = useState("");
  const [industry, setIndustry] = useState("");
  const [goal, setGoal] = useState(NO_GOAL_VALUE);
  const [interests, setInterests] = useState<string[]>([]);
  const [showOptional, setShowOptional] = useState(false);

  function toggleInterest(value: string) {
    setInterests((prev) =>
      prev.includes(value)
        ? prev.filter((item) => item !== value)
        : [...prev, value],
    );
  }

  // W ramce na stronie organizatora formularz jest zwarty: pary pól obok siebie już od 420 px
  // (breakpoint liczy się od szerokości ramki), niższe pola, dane opcjonalne zwinięte.
  const inputClass = embed ? "h-10 text-base" : "h-12 text-base";
  const pairGrid = embed ? "grid gap-3 min-[420px]:grid-cols-2" : "grid gap-4 sm:grid-cols-2";
  const requiredExtra = EMBED_FIELD_ORDER.filter((f) => required.includes(f));
  const optionalExtra = EMBED_FIELD_ORDER.filter((f) => !required.includes(f));

  const extraFields: Record<AttendeeField, ReactNode> = {
    company: (
      <div className="flex flex-col gap-2">
        <Label htmlFor="company">Firma{mark("company")}</Label>
        <Input
          id="company"
          name="company"
          required={required.includes("company")}
          value={company}
          onChange={(e) => setCompany(e.target.value)}
          autoComplete="organization"
          className={inputClass}
        />
      </div>
    ),
    job_title: (
      <div className="flex flex-col gap-2">
        <Label htmlFor="job_title">Stanowisko{mark("job_title")}</Label>
        <Input
          id="job_title"
          name="job_title"
          required={required.includes("job_title")}
          value={jobTitle}
          onChange={(e) => setJobTitle(e.target.value)}
          autoComplete="organization-title"
          className={inputClass}
        />
      </div>
    ),
    industry: (
      <div className="flex flex-col gap-2">
        <Label htmlFor="industry">Branża{mark("industry")}</Label>
        <Input
          id="industry"
          name="industry"
          required={required.includes("industry")}
          value={industry}
          onChange={(e) => setIndustry(e.target.value)}
          className={inputClass}
        />
      </div>
    ),
    interests: (
      <fieldset className={cn("flex flex-col gap-2", embed && "col-span-full")}>
        <legend className="mb-2 text-sm font-medium leading-none">Zainteresowania{mark("interests")}</legend>
        <div className="flex flex-wrap gap-2">
          {interestOptions.map((option) => {
            const selected = interests.includes(option);
            return (
              <button
                key={option}
                type="button"
                aria-pressed={selected}
                onClick={() => toggleInterest(option)}
                className={cn(
                  "rounded-full border px-4 py-2 text-sm transition-colors",
                  selected
                    ? "border-primary bg-primary text-primary-foreground"
                    : "border-input bg-background text-foreground hover:border-primary/50",
                )}
              >
                {option}
              </button>
            );
          })}
        </div>
        {interests.map((interest) => (
          <input
            key={interest}
            type="hidden"
            name="interests"
            value={interest}
          />
        ))}
      </fieldset>
    ),
    goal: (
      <div className="flex flex-col gap-2">
        <Label htmlFor="goal">Cel udziału{mark("goal")}</Label>
        <input
          type="hidden"
          name="goal"
          value={goal === NO_GOAL_VALUE ? "" : goal}
        />
        <Select value={goal} onValueChange={setGoal}>
          <SelectTrigger id="goal" className={cn("w-full", inputClass, embed && "data-[size=default]:h-10")}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={NO_GOAL_VALUE}>Nie wybrano</SelectItem>
            {GOAL_OPTIONS.map((option) => (
              <SelectItem key={option.value} value={option.value}>
                {option.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
    ),
  };
  const renderField = (f: AttendeeField) => <Fragment key={f}>{extraFields[f]}</Fragment>;

  if (state.status === "already_registered") {
    return (
      <Card className="w-full shadow-lg">
        <CardHeader>
          <CardTitle>Jesteś już zarejestrowany(-a)</CardTitle>
        </CardHeader>
        <CardContent>
          <p role="status" className="rounded-md bg-muted px-3 py-3 text-sm">
            {state.message}
          </p>
        </CardContent>
      </Card>
    );
  }

  return (
    <Card className={cn("w-full shadow-lg", embed && "gap-4 py-5")}>
        <CardHeader>
          <CardTitle className={embed ? "text-lg" : "text-xl"}>{title}</CardTitle>
          <CardDescription>Pola oznaczone * są wymagane.</CardDescription>
        </CardHeader>
        <CardContent>
          <form
            // Wysyłka przez onSubmit (nie action): bez automatycznego resetu formularza po błędzie,
            // który odznaczał zgody (Radix wraca do stanu początkowego przy „reset”).
            onSubmit={(e) => {
              e.preventDefault();
              const data = new FormData(e.currentTarget);
              startTransition(() => formAction(data));
            }}
            className={cn("flex flex-col", embed ? "gap-4" : "gap-5")}
          >
            {embed && <input type="hidden" name="embed" value="1" />}
            <div className={pairGrid}>
              <div className="flex flex-col gap-2">
                <Label htmlFor="first_name">Imię *</Label>
                <Input
                  id="first_name"
                  name="first_name"
                  value={firstName}
                  onChange={(e) => setFirstName(e.target.value)}
                  required
                  autoComplete="given-name"
                  className={inputClass}
                />
              </div>
              <div className="flex flex-col gap-2">
                <Label htmlFor="last_name">Nazwisko *</Label>
                <Input
                  id="last_name"
                  name="last_name"
                  value={lastName}
                  onChange={(e) => setLastName(e.target.value)}
                  required
                  autoComplete="family-name"
                  className={inputClass}
                />
              </div>
            </div>
            <div className="flex flex-col gap-2">
              <Label htmlFor="email">E-mail *</Label>
              <Input
                id="email"
                name="email"
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                required
                autoComplete="email"
                inputMode="email"
                className={inputClass}
              />
            </div>
            {embed ? (
              <>
                {requiredExtra.length > 0 && <div className={pairGrid}>{requiredExtra.map(renderField)}</div>}
                {optionalExtra.length > 0 && (
                  <div className="flex flex-col gap-3">
                    <button
                      type="button"
                      aria-expanded={showOptional}
                      aria-controls="optional-fields"
                      onClick={() => setShowOptional((v) => !v)}
                      className="flex min-h-10 items-center justify-between gap-2 rounded-md border border-dashed px-3 py-2 text-left text-sm font-medium transition-colors hover:border-primary/50"
                    >
                      {showOptional ? "Ukryj dodatkowe informacje" : "Dodaj więcej informacji (opcjonalnie)"}
                      <ChevronDown
                        className={cn("size-4 shrink-0 transition-transform", showOptional && "rotate-180")}
                        aria-hidden="true"
                      />
                    </button>
                    {/* Zwinięte pola zostają w formularzu — wpisane dane wysyłają się także po zwinięciu. */}
                    <div id="optional-fields" className={showOptional ? pairGrid : "hidden"}>
                      {optionalExtra.map(renderField)}
                    </div>
                  </div>
                )}
              </>
            ) : (
              OPTIONAL_ATTENDEE_FIELDS.map(renderField)
            )}
            <div className={cn("flex flex-col border-t pt-4", embed ? "gap-3" : "gap-4")}>
              <div className="flex items-start gap-3">
                <Checkbox
                  id="gdpr_consent"
                  name="gdpr_consent"
                  required
                  checked={gdprConsent}
                  onCheckedChange={(v) => setGdprConsent(v === true)}
                />
                <Label htmlFor="gdpr_consent" className="block text-sm leading-snug font-normal">
                  Wyrażam zgodę na przetwarzanie moich danych osobowych w celu
                  organizacji wydarzenia „{event.name}” zgodnie z RODO oraz{" "}
                  <a
                    href="/privacy"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-primary underline"
                  >
                    Polityką prywatności
                  </a>
                  .
                </Label>
              </div>
              <div className="flex items-start gap-3">
                <Checkbox
                  id="marketing_consent"
                  name="marketing_consent"
                  checked={marketingConsent}
                  onCheckedChange={(v) => setMarketingConsent(v === true)}
                />
                <Label htmlFor="marketing_consent" className="block text-sm leading-snug font-normal">
                  Wyrażam zgodę na otrzymywanie informacji marketingowych
                  (opcjonalnie).
                </Label>
              </div>
            </div>
            <div aria-live="assertive">
              {state.status === "error" && (
                <p role="alert" className="text-sm text-destructive">
                  {state.message}
                </p>
              )}
            </div>
            <Button type="submit" size="lg" disabled={isPending} className={embed ? "h-11 text-base" : "h-12 text-base"}>
              {isPending ? "Rejestrowanie..." : "Zarejestruj się"}
            </Button>
          </form>
        </CardContent>
    </Card>
  );
}
