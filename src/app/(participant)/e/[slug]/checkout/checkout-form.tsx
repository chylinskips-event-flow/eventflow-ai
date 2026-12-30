"use client";

import { startTransition, useActionState, useRef, useState, useTransition, type RefObject } from "react";
import { RequiredProfileFields } from "@/components/required-profile-fields";
import type { AttendeeField } from "@/lib/attendee-fields";
import {
  completeFreeCheckout,
  startPaidCheckout,
  type FreeCheckoutState,
  type PaidCheckoutState,
} from "./actions";
import { fetchInvoiceCompanyFromGus } from "./gus-actions";
import type { GusCompanyField } from "@/lib/invoice-gus-lookup";
import type { TicketType } from "@/lib/tickets";
import { formatPrice } from "@/lib/tickets";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import { Card, CardContent } from "@/components/ui/card";
import { Loader2, Tag } from "lucide-react";
import { DEFAULT_INVOICE_COUNTRY, INVOICE_LIMITS, type InvoiceBuyerType } from "@/lib/invoice-request-core";
import { cn } from "@/lib/utils";

const init: FreeCheckoutState = { status: "idle" };
const initPaid: PaidCheckoutState = { status: "idle" };

export function CheckoutForm({
  eventId,
  slug,
  ticket,
  requiredFields = [],
  interestOptions = [],
  invoiceIssuer = null,
  gusLookupEnabled = false,
}: {
  eventId: string;
  slug: string;
  ticket: TicketType;
  /** Obowiązkowe pola profilu ustawione przez organizatora. */
  requiredFields?: AttendeeField[];
  interestOptions?: string[];
  /** Kto wystawia faktury (nazwa organizacji organizatora) — informacja przy prośbie o fakturę. */
  invoiceIssuer?: string | null;
  /** Przycisk „Pobierz dane z GUS” przy NIP-ie (serwer ma skonfigurowany klucz BIR GUS). */
  gusLookupEnabled?: boolean;
}) {
  const isFree = ticket.price === 0;

  // Controlled field state — preserved on server-side validation errors
  const [firstName, setFirstName] = useState("");
  const [lastName, setLastName] = useState("");
  const [email, setEmail] = useState("");
  const [gdpr, setGdpr] = useState(false);
  const [marketing, setMarketing] = useState(false);
  const [invoiceWanted, setInvoiceWanted] = useState(false);
  const [invoiceType, setInvoiceType] = useState<InvoiceBuyerType>("company");

  const freeAction = completeFreeCheckout.bind(null, eventId, slug, ticket.id);
  const paidAction = startPaidCheckout.bind(null, eventId, slug, ticket.id);

  // Hooks called unconditionally (React rules)
  const [freeState, freeFormAction, isFreeP] = useActionState<FreeCheckoutState, FormData>(
    freeAction,
    init,
  );
  const [paidState, paidFormAction, isPaidP] = useActionState<PaidCheckoutState, FormData>(
    paidAction,
    initPaid,
  );

  const state = isFree ? freeState : paidState;
  const formAction = isFree ? freeFormAction : paidFormAction;
  const isPending = isFree ? isFreeP : isPaidP;

  return (
    <div className="flex w-full flex-col gap-4">
      <Card className="shadow-lg">
        <CardContent className="flex flex-col gap-6">
          {/* Wybrany bilet */}
          <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-1 rounded-xl bg-muted/60 p-4">
            <div className="min-w-0">
              <div className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Wybrany bilet</div>
              <div className="font-semibold">{ticket.name}</div>
              {ticket.description && (
                <div className="text-sm text-muted-foreground">{ticket.description}</div>
              )}
            </div>
            <div className="shrink-0 text-2xl font-bold tracking-tight">{formatPrice(ticket.price)}</div>
          </div>

          <form
            // onSubmit zamiast action: bez resetu formularza po błędzie (zgody i pola zostają).
            onSubmit={(e) => {
              e.preventDefault();
              const data = new FormData(e.currentTarget);
              startTransition(() => formAction(data));
            }}
            className="space-y-5"
          >
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <Label htmlFor="co-first">Imię *</Label>
                <Input
                  id="co-first"
                  name="first_name"
                  required
                  maxLength={100}
                  autoFocus
                  autoComplete="given-name"
                  value={firstName}
                  onChange={(e) => setFirstName(e.target.value)}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="co-last">Nazwisko *</Label>
                <Input
                  id="co-last"
                  name="last_name"
                  required
                  maxLength={100}
                  autoComplete="family-name"
                  value={lastName}
                  onChange={(e) => setLastName(e.target.value)}
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="co-email">Adres e-mail *</Label>
              <Input
                id="co-email"
                name="email"
                type="email"
                required
                maxLength={255}
                autoComplete="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
              />
              <p className="text-xs text-muted-foreground">
                Na ten adres wyślemy bilet z kodem QR.
              </p>
            </div>

            <RequiredProfileFields required={requiredFields} interestOptions={interestOptions} />

            {!isFree && (
              <details className="group">
                <summary className="flex cursor-pointer items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground">
                  <Tag className="size-3.5" />
                  Mam kod rabatowy
                </summary>
                <div className="mt-2 space-y-1.5">
                  <Label htmlFor="co-discount">Kod rabatowy</Label>
                  <Input
                    id="co-discount"
                    name="discount_code"
                    maxLength={50}
                    placeholder="np. EARLYBIRD2026"
                    className="uppercase"
                  />
                </div>
              </details>
            )}

            {!isFree && (
              <InvoiceFields
                wanted={invoiceWanted}
                onWantedChange={setInvoiceWanted}
                type={invoiceType}
                onTypeChange={setInvoiceType}
                issuer={invoiceIssuer}
                gusSlug={gusLookupEnabled ? slug : null}
              />
            )}

            <div className="space-y-3 rounded-lg border p-4">
              <div className="flex items-start gap-3">
                <Checkbox
                  id="co-gdpr"
                  name="gdpr_consent"
                  value="1"
                  required
                  className="mt-0.5"
                  checked={gdpr}
                  onCheckedChange={(v) => setGdpr(Boolean(v))}
                />
                <Label htmlFor="co-gdpr" className="block font-normal leading-relaxed">
                  Wyrażam zgodę na przetwarzanie moich danych osobowych przez organizatora
                  w celu uczestnictwa w wydarzeniu zgodnie z RODO oraz{" "}
                  <a
                    href="/privacy"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-primary underline"
                  >
                    Polityką prywatności
                  </a>
                  . *
                </Label>
              </div>
              <div className="flex items-start gap-3">
                <Checkbox
                  id="co-marketing"
                  name="marketing_consent"
                  value="on"
                  className="mt-0.5"
                  checked={marketing}
                  onCheckedChange={(v) => setMarketing(Boolean(v))}
                />
                <Label htmlFor="co-marketing" className="block font-normal leading-relaxed">
                  Wyrażam zgodę na przesyłanie informacji marketingowych przez organizatora.
                </Label>
              </div>
            </div>

            {state.status === "already_registered" && state.message && (
              <p role="status" className="rounded-lg bg-muted p-3 text-sm">
                {state.message}
              </p>
            )}

            {state.status === "error" && state.message && (
              <p role="alert" className="rounded-lg bg-destructive/10 p-3 text-sm text-destructive">
                {state.message}
              </p>
            )}

            <Button type="submit" size="lg" className="w-full" disabled={isPending}>
              {isPending
                ? "Przetwarzanie..."
                : isFree
                ? "Zarejestruj się bezpłatnie"
                : `Przejdź do płatności (${formatPrice(ticket.price)})`}
            </Button>

            {!isFree && (
              <p className="text-center text-xs text-muted-foreground">
                Zostaniesz przekierowany do bezpiecznej strony Przelewy24 (BLIK, karta, przelew).
              </p>
            )}
          </form>
        </CardContent>
      </Card>
    </div>
  );
}

/** Pola wypełniane z GUS i ich limity (te same co maxLength i walidacja serwera). */
const GUS_FIELDS: { field: GusCompanyField; limit: number; label: string }[] = [
  { field: "name", limit: INVOICE_LIMITS.name, label: "Nazwa" },
  { field: "street", limit: INVOICE_LIMITS.street, label: "Ulica i numer" },
  { field: "postal_code", limit: INVOICE_LIMITS.postalCode, label: "Kod pocztowy" },
  { field: "city", limit: INVOICE_LIMITS.city, label: "Miasto" },
];

/**
 * Wartość wpisana skryptem nie podlega maxLength (przeglądarka nie zgłasza tooLong) — za długie pole
 * oznaczamy błędem walidacji, który blokuje wysłanie formularza, dopóki kupujący go nie skróci.
 */
function markLength(el: HTMLInputElement, limit: number) {
  const tooLong = el.value.length > limit;
  el.setCustomValidity(tooLong ? `Skróć do ${limit} znaków (teraz ${el.value.length}).` : "");
  if (tooLong) el.setAttribute("aria-invalid", "true");
  else el.removeAttribute("aria-invalid");
}

/** NIP do porównań (bez kresek, spacji i prefiksu PL). */
const nipKey = (v: string) => v.toUpperCase().replace(/^\s*PL/, "").replace(/[^0-9A-Z]/g, "");

type GusStatus = { tone: "ok" | "warning" | "error"; message: string };

/**
 * Prośba o fakturę (tylko bilety płatne). Pola są w DOM tylko po zaznaczeniu — serwer i tak
 * waliduje wszystko sam (parseInvoiceForm). Fakturę wystawia organizator, nie Eventro.
 */
function InvoiceFields({
  wanted,
  onWantedChange,
  type,
  onTypeChange,
  issuer,
  gusSlug,
}: {
  wanted: boolean;
  onWantedChange: (v: boolean) => void;
  type: InvoiceBuyerType;
  onTypeChange: (v: InvoiceBuyerType) => void;
  issuer: string | null;
  /** Slug wydarzenia dla „Pobierz dane z GUS”; null — przycisk ukryty. */
  gusSlug: string | null;
}) {
  const company = type === "company";
  // Pola niekontrolowane — pobranie z GUS wpisuje wartości bezpośrednio; kupujący może je potem poprawić.
  const nameRef = useRef<HTMLInputElement>(null);
  const nipRef = useRef<HTMLInputElement>(null);
  const streetRef = useRef<HTMLInputElement>(null);
  const postalRef = useRef<HTMLInputElement>(null);
  const cityRef = useRef<HTMLInputElement>(null);
  const countryRef = useRef<HTMLInputElement>(null);
  const [gusPending, startGus] = useTransition();
  const [gusResult, setGusResult] = useState<GusStatus | null>(null);
  // Ostatnie wypełnienie z GUS: NIP i wpisane wartości. Gdy kolejny NIP nie da wyniku, czyścimy pola,
  // które nadal mają dane poprzedniej firmy (inaczej zamówienie miałoby NIP firmy B z nazwą firmy A).
  const lastFill = useRef<{ nip: string; values: Partial<Record<GusCompanyField, string>> } | null>(null);
  const fieldRefs: Record<GusCompanyField, RefObject<HTMLInputElement | null>> = {
    name: nameRef,
    street: streetRef,
    postal_code: postalRef,
    city: cityRef,
  };

  function handleWantedChange(v: boolean) {
    setGusResult(null);
    lastFill.current = null;
    onWantedChange(v);
  }

  function fetchFromGus() {
    const nip = nipRef.current?.value ?? "";
    // W trakcie pobierania przycisk ma tylko aria-disabled (nie disabled — fokus zostaje na nim).
    if (!gusSlug || gusPending) return;
    if (!nip.trim()) {
      setGusResult({ tone: "error", message: "Wpisz NIP, aby pobrać dane z GUS." });
      nipRef.current?.focus();
      return;
    }
    setGusResult(null);
    startGus(async () => {
      try {
        const res = await fetchInvoiceCompanyFromGus(gusSlug, nip);
        if (res.status === "found") {
          const values: Partial<Record<GusCompanyField, string>> = {};
          for (const { field, limit } of GUS_FIELDS) {
            const el = fieldRefs[field].current;
            const v = res.company[field].trim();
            if (!el) continue;
            // Puste wartości z GUS nie kasują tego, co kupujący już wpisał.
            if (v) {
              el.value = v;
              values[field] = v;
            }
            markLength(el, limit);
          }
          if (countryRef.current) countryRef.current.value = DEFAULT_INVOICE_COUNTRY;
          lastFill.current = { nip: nipKey(nip), values };
          const tooLong = GUS_FIELDS.filter((f) => res.tooLong.includes(f.field)).map((f) => f.label);
          setGusResult({
            tone: tooLong.length > 0 ? "warning" : "ok",
            message: tooLong.length > 0 ? `${res.message} Za długie: ${tooLong.join(", ")}.` : res.message,
          });
        } else {
          let message = res.message;
          const prev = lastFill.current;
          if (prev && prev.nip !== nipKey(nip)) {
            let cleared = false;
            for (const { field, limit } of GUS_FIELDS) {
              const el = fieldRefs[field].current;
              if (el && prev.values[field] !== undefined && el.value === prev.values[field]) {
                el.value = "";
                markLength(el, limit);
                cleared = true;
              }
            }
            lastFill.current = null;
            if (cleared) message += " Usunięto dane pobrane dla poprzedniego NIP-u.";
          }
          setGusResult({ tone: res.tone, message });
        }
      } catch {
        setGusResult({ tone: "warning", message: "Usługa GUS chwilowo niedostępna — wpisz dane ręcznie." });
      }
    });
  }

  return (
    <div className="space-y-4 rounded-lg border p-4">
      <div className="flex items-start gap-3">
        <Checkbox
          id="co-invoice"
          name="invoice_requested"
          value="on"
          className="mt-0.5"
          checked={wanted}
          onCheckedChange={(v) => handleWantedChange(Boolean(v))}
        />
        <Label htmlFor="co-invoice" className="block font-normal leading-relaxed">
          Chcę fakturę
          <span className="block text-xs text-muted-foreground">
            Fakturę wystawi organizator{issuer ? ` (${issuer})` : ""} i prześle ją na podany adres e-mail.
          </span>
        </Label>
      </div>

      {wanted && (
        <div className="space-y-4">
          {/* Natywne pola radio (strzałki i jeden przystanek Tab z przeglądarki), wyglądające jak segmenty. */}
          <fieldset className="inline-flex rounded-lg border p-0.5">
            <legend className="sr-only">Rodzaj nabywcy</legend>
            {(["company", "person"] as const).map((t) => (
              <label
                key={t}
                className={cn(
                  "cursor-pointer rounded-md px-3 py-1 text-sm transition-colors has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ring",
                  type === t ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:text-foreground",
                )}
              >
                <input
                  type="radio"
                  name="invoice_type"
                  value={t}
                  checked={type === t}
                  onChange={() => onTypeChange(t)}
                  className="sr-only"
                />
                {t === "company" ? "Firma" : "Osoba prywatna"}
              </label>
            ))}
          </fieldset>

          <div className="space-y-1.5">
            <Label htmlFor="co-inv-name">{company ? "Nazwa firmy *" : "Imię i nazwisko *"}</Label>
            <Input
              id="co-inv-name"
              name="invoice_name"
              ref={nameRef}
              required
              maxLength={INVOICE_LIMITS.name}
              onInput={(e) => markLength(e.currentTarget, INVOICE_LIMITS.name)}
              autoComplete={company ? "organization" : "name"}
            />
          </div>

          {/* Ukryte (nie odmontowane) dla osoby prywatnej — powrót do „Firma” nie kasuje wpisanego NIP-u;
              wyłączone pole nie trafia do formularza. */}
          <div className="space-y-1.5" hidden={!company}>
            <Label htmlFor="co-inv-nip">NIP *</Label>
            <div className="flex flex-col gap-2 sm:flex-row">
              <Input
                id="co-inv-nip"
                name="invoice_nip"
                ref={nipRef}
                required={company}
                disabled={!company}
                maxLength={INVOICE_LIMITS.nip + 6}
                inputMode="text"
                placeholder="np. 123-456-32-18"
                aria-describedby={gusSlug ? "co-inv-gus-status" : undefined}
                // Komunikat GUS dotyczy NIP-u, dla którego pobrano dane — po zmianie znika.
                onChange={gusSlug ? () => setGusResult(null) : undefined}
              />
              {gusSlug && (
                <Button
                  type="button"
                  variant="outline"
                  className="shrink-0"
                  onClick={fetchFromGus}
                  disabled={!company}
                  aria-disabled={gusPending || undefined}
                  aria-busy={gusPending}
                >
                  {gusPending && <Loader2 className="size-4 animate-spin" aria-hidden="true" />}
                  {gusPending ? "Pobieranie…" : "Pobierz dane z GUS"}
                </Button>
              )}
            </div>
            {gusSlug && (
              <p
                id="co-inv-gus-status"
                role="status"
                aria-live="polite"
                className={cn(
                  "text-xs",
                  gusResult?.tone === "ok" && "text-emerald-700 dark:text-emerald-400",
                  gusResult?.tone === "warning" && "text-amber-700 dark:text-amber-400",
                  gusResult?.tone === "error" && "text-destructive",
                )}
              >
                {gusResult?.message ?? ""}
              </p>
            )}
            <p className="text-xs text-muted-foreground">
              Firma z innego kraju UE: numer VAT z prefiksem kraju, np. DE123456789. Spoza UE: numer podatkowy
              firmy i jej kraj w polu „Kraj”.
            </p>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="co-inv-street">Ulica i numer *</Label>
            <Input
              id="co-inv-street"
              name="invoice_street"
              ref={streetRef}
              required
              maxLength={INVOICE_LIMITS.street}
              onInput={(e) => markLength(e.currentTarget, INVOICE_LIMITS.street)}
              autoComplete="street-address"
            />
          </div>

          <div className="grid grid-cols-[8rem_1fr] gap-4">
            <div className="space-y-1.5">
              <Label htmlFor="co-inv-postal">Kod pocztowy *</Label>
              <Input
                id="co-inv-postal"
                name="invoice_postal_code"
                ref={postalRef}
                required
                maxLength={INVOICE_LIMITS.postalCode}
                onInput={(e) => markLength(e.currentTarget, INVOICE_LIMITS.postalCode)}
                autoComplete="postal-code"
                placeholder="00-000"
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="co-inv-city">Miasto *</Label>
              <Input
                id="co-inv-city"
                name="invoice_city"
                ref={cityRef}
                required
                maxLength={INVOICE_LIMITS.city}
                onInput={(e) => markLength(e.currentTarget, INVOICE_LIMITS.city)}
                autoComplete="address-level2"
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="co-inv-country">Kraj</Label>
            <Input
              id="co-inv-country"
              name="invoice_country"
              ref={countryRef}
              maxLength={INVOICE_LIMITS.country}
              defaultValue={DEFAULT_INVOICE_COUNTRY}
              autoComplete="country-name"
            />
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="co-inv-email">E-mail do faktury</Label>
            <Input
              id="co-inv-email"
              name="invoice_email"
              type="email"
              maxLength={INVOICE_LIMITS.email}
              placeholder="Domyślnie adres e-mail kupującego"
            />
          </div>
        </div>
      )}
    </div>
  );
}
