"use client";

import { Fragment, startTransition, useActionState, useEffect, useRef, useState, type ReactNode } from "react";
import { ChevronDown } from "lucide-react";
import { InvoiceBuyerFields } from "@/components/invoice-buyer-fields";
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
import type { InvoiceBuyerType } from "@/lib/invoice-request-core";
import { TERMS_ACCEPTED_FIELD, TERMS_FINGERPRINT_FIELD, termsReminder } from "@/lib/no-show-core";
import type { RegisterFormEvent } from "@/lib/register-form-event";

const initialState: RegisterAttendeeState = { status: "idle" };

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

  // Opłata za nieobecność i dane do faktury (ustawienia wydarzenia; bez nich formularz jak dotąd).
  // W ramce dane do faktury są drugim krokiem, żeby formularz na stronie organizatora był krótki.
  const [terms, setTerms] = useState(event.terms);
  const [termsAccepted, setTermsAccepted] = useState(false);
  const [invoiceMode, setInvoiceMode] = useState(event.invoiceMode);
  const [invoiceWanted, setInvoiceWanted] = useState(false);
  const [invoiceType, setInvoiceType] = useState<InvoiceBuyerType>("company");
  const [step, setStep] = useState<1 | 2>(1);
  const stepped = embed && invoiceMode !== "off";
  const stepHeadingRef = useRef<HTMLHeadingElement>(null);
  const noticeRef = useRef<HTMLElement>(null);
  const errorRef = useRef<HTMLParagraphElement>(null);

  // Nowa odpowiedź serwera: aktualne ustawienia (mogły się zmienić od otwarcia formularza) i krok
  // z polem do poprawienia.
  const [handledState, setHandledState] = useState(state);
  if (state !== handledState) {
    setHandledState(state);
    if (state.current) {
      setTerms(state.current.terms);
      setInvoiceMode(state.current.invoiceMode);
    }
    if (state.termsChanged) setTermsAccepted(false);
    if (state.step) setStep(state.step);
  }

  // Fokus po błędzie: nowe warunki do przeczytania albo komunikat przy przycisku.
  useEffect(() => {
    if (state.status !== "error") return;
    if (state.termsChanged) noticeRef.current?.focus();
    else if (state.step && (state.current || stepped)) errorRef.current?.focus();
  }, [state, stepped]);

  function goToStep(next: 1 | 2) {
    setStep(next);
    // Nagłówek jest w obu krokach tym samym elementem — czytnik ekranu odczyta nowy krok.
    requestAnimationFrame(() => stepHeadingRef.current?.focus());
  }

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

  const termsNotice = terms && (
    <section
      ref={noticeRef}
      tabIndex={-1}
      aria-labelledby="no-show-notice-title"
      className="rounded-lg border-2 border-primary bg-accent p-4 text-sm text-accent-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring"
    >
      {state.termsChanged && <p className="mb-2 font-semibold">{state.message}</p>}
      <h3 id="no-show-notice-title" className="text-base font-bold">
        Ważne: opłata za nieobecność {terms.feeLabel}
      </h3>
      <p className="mt-1 leading-relaxed">{terms.notice}</p>
    </section>
  );

  const attendeeFields = (
    <>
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
    </>
  );

  const termsConsent = terms && (
    <div className="flex items-start gap-3 rounded-lg border-2 border-primary p-3">
      <input type="hidden" name={TERMS_FINGERPRINT_FIELD} value={terms.fingerprint} />
      <Checkbox
        id="no_show_terms"
        name={TERMS_ACCEPTED_FIELD}
        required
        checked={termsAccepted}
        onCheckedChange={(v) => setTermsAccepted(v === true)}
      />
      <Label htmlFor="no_show_terms" className="block text-sm leading-snug font-medium">
        {terms.consent} *
      </Label>
    </div>
  );

  const consents = (
    <>
      {termsConsent}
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
    </>
  );

  const invoiceFields = (
    <InvoiceBuyerFields
      idPrefix="reg"
      type={invoiceType}
      onTypeChange={setInvoiceType}
      gusSlug={event.gusLookupEnabled ? event.slug : null}
      emailPlaceholder="Domyślnie adres e-mail z formularza"
      suggestedName={invoiceType === "company" ? company.trim() : `${firstName.trim()} ${lastName.trim()}`.trim()}
    />
  );

  const invoiceSection = invoiceMode !== "off" && (
    <section aria-labelledby={stepped ? undefined : "invoice-title"} className="flex flex-col gap-4 rounded-lg border p-4">
      <div>
        {/* W ramce ten sam tytuł ma nagłówek kroku 2. */}
        {!stepped && (
          <h3 id="invoice-title" className="mb-1 text-sm font-semibold">
            Dane do ewentualnej faktury{invoiceMode === "optional" && " (opcjonalnie)"}
          </h3>
        )}
        <p className="text-sm text-muted-foreground">
          {terms
            ? "Zbieramy je na wypadek opłaty za nieobecność. Organizator użyje ich tylko wtedy, gdy opłata będzie należna. Jeśli przyjdziesz na wydarzenie, faktury nie będzie."
            : "Organizator użyje ich tylko do wystawienia ewentualnej faktury."}
        </p>
      </div>
      {invoiceMode === "optional" && (
        <div className="flex items-start gap-3">
          <Checkbox
            id="invoice_requested"
            name="invoice_requested"
            checked={invoiceWanted}
            onCheckedChange={(v) => setInvoiceWanted(v === true)}
          />
          <Label htmlFor="invoice_requested" className="block text-sm leading-snug font-normal">
            Chcę podać dane do faktury
          </Label>
        </div>
      )}
      {(invoiceMode === "required" || invoiceWanted) && invoiceFields}
    </section>
  );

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
              if (stepped && step === 1) {
                goToStep(2);
                return;
              }
              const data = new FormData(e.currentTarget);
              startTransition(() => formAction(data));
            }}
            className={cn("flex flex-col", embed ? "gap-4" : "gap-5")}
          >
            {embed && <input type="hidden" name="embed" value="1" />}
            {stepped && (
              <h2
                ref={stepHeadingRef}
                tabIndex={-1}
                className="rounded-sm text-sm font-semibold outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                {step === 1 ? "Krok 1 z 2: dane uczestnika" : `Krok 2 z 2: dane do ewentualnej faktury${invoiceMode === "optional" ? " (opcjonalnie)" : ""}`}
              </h2>
            )}
            {stepped ? (
              // Ukryty krok zostaje w formularzu: „Wstecz” niczego nie kasuje, a wysyłka obejmuje oba kroki.
              <div className={step === 1 ? "flex flex-col gap-4" : "hidden"}>
                {termsNotice}
                {attendeeFields}
                {consents}
              </div>
            ) : (
              <>
                {termsNotice}
                {attendeeFields}
                {invoiceSection}
                {consents}
              </>
            )}
            {/* Wyłączone pola nie są sprawdzane ani wysyłane, więc „Dalej” waliduje tylko krok 1. */}
            {stepped && (
              <fieldset disabled={step === 1} className={step === 2 ? "min-w-0" : "hidden"}>
                <legend className="sr-only">Dane do ewentualnej faktury</legend>
                {invoiceSection}
              </fieldset>
            )}
            <div aria-live="assertive">
              {state.status === "error" && !(stepped && state.step && state.step !== step) && (
                <p ref={errorRef} tabIndex={-1} role="alert" className="text-sm text-destructive">
                  {state.message}
                </p>
              )}
            </div>
            {terms && (!stepped || step === 2) && <p className="text-sm font-medium">{termsReminder(terms)}</p>}
            {stepped ? (
              <div className="flex gap-3">
                {step === 2 && (
                  <Button
                    type="button"
                    variant="outline"
                    size="lg"
                    disabled={isPending}
                    onClick={() => goToStep(1)}
                    className="h-11 text-base"
                  >
                    Wstecz
                  </Button>
                )}
                <Button
                  type="submit"
                  size="lg"
                  disabled={isPending}
                  // Podwójne kliknięcie „Dalej” nie może od razu wysłać zgłoszenia z kroku 2.
                  onClick={(e) => {
                    if (e.detail > 1) e.preventDefault();
                  }}
                  className="h-11 flex-1 text-base"
                >
                  {isPending ? "Rejestrowanie..." : step === 1 ? "Dalej" : "Zarejestruj się"}
                </Button>
              </div>
            ) : (
              <Button type="submit" size="lg" disabled={isPending} className={embed ? "h-11 text-base" : "h-12 text-base"}>
                {isPending ? "Rejestrowanie..." : "Zarejestruj się"}
              </Button>
            )}
          </form>
        </CardContent>
    </Card>
  );
}
