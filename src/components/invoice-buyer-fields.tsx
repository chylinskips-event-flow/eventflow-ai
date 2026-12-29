"use client";

import { useEffect, useRef, useState, useTransition, type RefObject } from "react";
import { Loader2 } from "lucide-react";
import { fetchInvoiceCompanyFromGus } from "@/app/(participant)/e/[slug]/checkout/gus-actions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import type { GusCompanyField } from "@/lib/invoice-gus-lookup";
import { DEFAULT_INVOICE_COUNTRY, INVOICE_LIMITS, type InvoiceBuyerType } from "@/lib/invoice-request-core";
import { cn } from "@/lib/utils";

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
 * Dane nabywcy do faktury (kasa biletów i formularz zapisu): rodzaj nabywcy, NIP z „Pobierz dane
 * z GUS”, adres, e-mail. Nazwy pól jak w parseInvoiceForm — serwer waliduje wszystko sam.
 * Fakturę wystawia organizator, nie Eventro.
 */
export function InvoiceBuyerFields({
  idPrefix,
  type,
  onTypeChange,
  gusSlug,
  emailPlaceholder,
  suggestedName = "",
}: {
  /** Początek identyfikatorów pól (np. co → co-inv-name). */
  idPrefix: string;
  type: InvoiceBuyerType;
  onTypeChange: (v: InvoiceBuyerType) => void;
  /** Slug wydarzenia dla „Pobierz dane z GUS”; null — przycisk ukryty. */
  gusSlug: string | null;
  emailPlaceholder: string;
  /** Podpowiedź nazwy z wcześniejszych pól formularza; nie nadpisuje tego, co ktoś wpisał. */
  suggestedName?: string;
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

  const lastSuggested = useRef("");

  useEffect(() => {
    const el = nameRef.current;
    if (!el || (el.value !== "" && el.value !== lastSuggested.current)) return;
    if (el.value === suggestedName) return;
    el.value = suggestedName;
    lastSuggested.current = suggestedName;
    markLength(el, INVOICE_LIMITS.name);
  }, [suggestedName]);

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
        <Label htmlFor={`${idPrefix}-inv-name`}>{company ? "Nazwa firmy *" : "Imię i nazwisko *"}</Label>
        <Input
          id={`${idPrefix}-inv-name`}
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
        <Label htmlFor={`${idPrefix}-inv-nip`}>NIP *</Label>
        <div className="flex flex-col gap-2 sm:flex-row">
          <Input
            id={`${idPrefix}-inv-nip`}
            name="invoice_nip"
            ref={nipRef}
            required={company}
            disabled={!company}
            maxLength={INVOICE_LIMITS.nip + 6}
            inputMode="text"
            placeholder="np. 123-456-32-18"
            aria-describedby={gusSlug ? `${idPrefix}-inv-gus-status` : undefined}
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
            id={`${idPrefix}-inv-gus-status`}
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
        <Label htmlFor={`${idPrefix}-inv-street`}>Ulica i numer *</Label>
        <Input
          id={`${idPrefix}-inv-street`}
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
          <Label htmlFor={`${idPrefix}-inv-postal`}>Kod pocztowy *</Label>
          <Input
            id={`${idPrefix}-inv-postal`}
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
          <Label htmlFor={`${idPrefix}-inv-city`}>Miasto *</Label>
          <Input
            id={`${idPrefix}-inv-city`}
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
        <Label htmlFor={`${idPrefix}-inv-country`}>Kraj</Label>
        <Input
          id={`${idPrefix}-inv-country`}
          name="invoice_country"
          ref={countryRef}
          maxLength={INVOICE_LIMITS.country}
          defaultValue={DEFAULT_INVOICE_COUNTRY}
          autoComplete="country-name"
        />
      </div>

      <div className="space-y-1.5">
        <Label htmlFor={`${idPrefix}-inv-email`}>E-mail do faktury</Label>
        <Input
          id={`${idPrefix}-inv-email`}
          name="invoice_email"
          type="email"
          maxLength={INVOICE_LIMITS.email}
          placeholder={emailPlaceholder}
        />
      </div>
    </div>
  );
}
