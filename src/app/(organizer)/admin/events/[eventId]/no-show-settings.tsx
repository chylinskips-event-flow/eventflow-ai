"use client";

import { useState } from "react";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { cn } from "@/lib/utils";
import { parseDateTimeLocal } from "@/lib/format";
import {
  FREE_CANCEL_DAYS_MAX,
  FREE_CANCEL_DAYS_MIN,
  buildNoShowTerms,
  feeInputValue,
  freeCancelUntil,
  getNoShowConfig,
  parseFeeInput,
  type NoShowEventFields,
  type RegistrationInvoiceMode,
} from "@/lib/no-show-core";
import {
  FEE_AMOUNT_FIELD,
  FEE_ENABLED_FIELD,
  FREE_CANCEL_DAYS_FIELD,
  INVOICE_MODE_FIELD,
  parseDaysInput,
} from "@/lib/no-show-settings";

const INVOICE_MODE_LABELS: Record<RegistrationInvoiceMode, string> = {
  off: "Nie zbieraj",
  optional: "Opcjonalne",
  required: "Obowiązkowe",
};

/**
 * Pola sekcji „Opłata za nieobecność i dane do faktury” w formularzu „Ogólne”. `startsAt` i `timezone`
 * to bieżące (jeszcze niezapisane) wartości formularza, żeby termin w podglądzie był aktualny.
 */
export function NoShowSettings({
  event,
  startsAt,
  timezone,
}: {
  event: NoShowEventFields;
  startsAt: string;
  timezone: string;
}) {
  const config = getNoShowConfig(event);
  const [enabled, setEnabled] = useState(config.feeNet !== null);
  const [amount, setAmount] = useState(feeInputValue(config.feeNet));
  const [days, setDays] = useState(String(config.freeCancelDays));
  const [invoiceMode, setInvoiceMode] = useState<RegistrationInvoiceMode>(config.invoiceMode);

  const feeNet = parseFeeInput(amount);
  const freeDays = parseDaysInput(days);
  const terms =
    enabled && feeNet !== null && freeDays !== null
      ? buildNoShowTerms({
          feeNet,
          freeCancelUntil: startsAt ? freeCancelUntil(parseDateTimeLocal(startsAt, timezone), freeDays, timezone) : null,
          timezone,
        })
      : null;

  return (
    <>
      <div
        className={cn(
          "flex items-start gap-3 rounded-xl border p-3 transition-colors",
          enabled ? "border-primary/30 bg-primary/5" : "border-transparent bg-muted/40",
        )}
      >
        {/* Stan tylko z kliknięcia, wartość w ukrytym polu — jak FormCheckbox w form.tsx. */}
        <Checkbox id={FEE_ENABLED_FIELD} checked={enabled} onClick={() => setEnabled(!enabled)} className="-mt-0.5" />
        <input type="hidden" name={FEE_ENABLED_FIELD} value={enabled ? "on" : ""} />
        <div className="flex flex-col gap-1">
          <Label htmlFor={FEE_ENABLED_FIELD} className="font-normal">
            Opłata za nieobecność
          </Label>
          <p className="text-xs text-muted-foreground">
            Udział jest bezpłatny, ale osoba, która nie odwoła rezerwacji w terminie i nie przyjdzie, płaci ustaloną
            kwotę. Uczestnik widzi warunki nad formularzem i musi je zaakceptować. Eventro nie pobiera tej opłaty ani nie
            wystawia faktur: po wydarzeniu dostajesz listę osób do obciążenia.
          </p>
        </div>
      </div>

      {enabled && (
        <>
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="flex flex-col gap-2">
              <Label htmlFor={FEE_AMOUNT_FIELD}>Kwota netto (zł)</Label>
              <Input
                id={FEE_AMOUNT_FIELD}
                name={FEE_AMOUNT_FIELD}
                inputMode="decimal"
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                placeholder="250"
                required
                aria-describedby="no_show_fee_hint"
              />
              <p id="no_show_fee_hint" className="text-xs text-muted-foreground">
                Od 1 do 10 000 zł. VAT doliczasz na fakturze.
              </p>
            </div>
            <div className="flex flex-col gap-2">
              <Label htmlFor={FREE_CANCEL_DAYS_FIELD}>Bezpłatne odwołanie do (dni przed wydarzeniem)</Label>
              <Input
                id={FREE_CANCEL_DAYS_FIELD}
                name={FREE_CANCEL_DAYS_FIELD}
                type="number"
                min={FREE_CANCEL_DAYS_MIN}
                max={FREE_CANCEL_DAYS_MAX}
                step={1}
                value={days}
                onChange={(e) => setDays(e.target.value)}
                required
                aria-describedby="free_cancel_days_hint"
              />
              <p id="free_cancel_days_hint" className="text-xs text-muted-foreground">
                Termin mija z końcem tego dnia, najpóźniej dzień przed wydarzeniem.
              </p>
            </div>
          </div>

          <div className="flex flex-col gap-2 rounded-xl border bg-muted/40 p-3 text-sm" aria-live="polite">
            <p className="text-xs font-medium text-muted-foreground">Tak zobaczą to uczestnicy</p>
            {terms ? (
              <>
                <p>{terms.notice}</p>
                <p className="flex items-start gap-2 text-muted-foreground">
                  <span aria-hidden="true" className="mt-0.5 size-4 shrink-0 rounded border bg-background" />
                  {terms.consent}
                </p>
              </>
            ) : (
              <p className="text-muted-foreground">Podaj poprawną kwotę i liczbę dni, żeby zobaczyć treść.</p>
            )}
          </div>
          {terms?.deadlinePassed && (
            <p className="text-xs text-amber-700 dark:text-amber-300">
              Termin bezpłatnego odwołania już minął, więc osoby zapisujące się teraz nie odwołają rezerwacji bez opłaty.
            </p>
          )}
          <p className="text-xs text-muted-foreground">
            Zmiany działają dla nowych zapisów. Osoby już zapisane mają kwotę i termin, które zaakceptowały, także gdy
            zmienisz datę wydarzenia. Opłata nie obejmuje osób zapisanych przed jej włączeniem, z biletem, z importu
            gości ani dodanych przez partnerów. Nie zapłaci też osoba, która zapisała się przed terminem odwołania, a Ty
            zatwierdzisz jej zgłoszenie dopiero po nim.
          </p>
        </>
      )}
      {(enabled || invoiceMode !== "off") && (
        <p className="text-xs text-muted-foreground">
          Gdy wydarzenie ma włączone bilety, zapis idzie przez zamówienie biletu: opłata za nieobecność i te dane do
          faktury wtedy nie działają.
        </p>
      )}

      <div className="flex flex-col gap-2">
        <Label htmlFor={INVOICE_MODE_FIELD}>Dane do faktury przy zapisie</Label>
        <input type="hidden" name={INVOICE_MODE_FIELD} value={invoiceMode} />
        <Select value={invoiceMode} onValueChange={(v) => setInvoiceMode(v as RegistrationInvoiceMode)}>
          <SelectTrigger id={INVOICE_MODE_FIELD} className="w-full sm:w-64">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {(Object.keys(INVOICE_MODE_LABELS) as RegistrationInvoiceMode[]).map((mode) => (
              <SelectItem key={mode} value={mode}>
                {INVOICE_MODE_LABELS[mode]}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <p className="text-xs text-muted-foreground">
          Uczestnik podaje je po swoich danych: firma z NIP-em albo osoba prywatna, adres i e-mail do faktury.
        </p>
        {enabled && invoiceMode === "off" && (
          <p className="text-xs text-amber-700 dark:text-amber-300">
            Bez tych danych trzeba będzie prosić o nie każdą nieobecną osobę po wydarzeniu.
          </p>
        )}
      </div>
    </>
  );
}
