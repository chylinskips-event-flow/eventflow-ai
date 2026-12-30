import {
  FREE_CANCEL_DAYS_MAX,
  FREE_CANCEL_DAYS_MIN,
  NO_SHOW_FEE_MAX,
  NO_SHOW_FEE_MIN,
  REGISTRATION_INVOICE_MODES,
  formatFee,
  parseFeeInput,
  type RegistrationInvoiceMode,
} from "@/lib/no-show-core";

// Ustawienia „Opłata za nieobecność i dane do faktury” z formularza organizatora — czysta logika.
// Pole nieobecne w formularzu (np. karta otwarta przed aktualizacją) = kolumna bez zmian.

export const FEE_ENABLED_FIELD = "no_show_fee_enabled";
export const FEE_AMOUNT_FIELD = "no_show_fee_net";
export const FREE_CANCEL_DAYS_FIELD = "free_cancel_days";
export const INVOICE_MODE_FIELD = "registration_invoice";

/** Kolumny events do zapisania (tylko te, które przyszły w formularzu). */
export type NoShowSettingsUpdate = {
  no_show_fee_net?: number | null;
  free_cancel_days?: number;
  registration_invoice?: RegistrationInvoiceMode;
};

export type NoShowSettingsResult = { ok: true; update: NoShowSettingsUpdate } | { ok: false; message: string };

/** Liczba dni z pola formularza; null = zły format albo poza zakresem. */
export function parseDaysInput(raw: string): number | null {
  const value = raw.trim();
  if (!/^\d{1,2}$/.test(value)) return null;
  const days = Number(value);
  return days >= FREE_CANCEL_DAYS_MIN && days <= FREE_CANCEL_DAYS_MAX ? days : null;
}

export function parseNoShowSettings(form: FormData): NoShowSettingsResult {
  const update: NoShowSettingsUpdate = {};

  if (form.has(FEE_ENABLED_FIELD)) {
    if (form.get(FEE_ENABLED_FIELD) !== "on") {
      // Wyłączona opłata: liczba dni zostaje na wypadek ponownego włączenia.
      update.no_show_fee_net = null;
    } else {
      const amount = form.get(FEE_AMOUNT_FIELD);
      const fee = typeof amount === "string" ? parseFeeInput(amount) : null;
      if (fee === null) {
        return {
          ok: false,
          message: `Podaj kwotę opłaty za nieobecność od ${formatFee(NO_SHOW_FEE_MIN)} do ${formatFee(NO_SHOW_FEE_MAX)} netto, np. 250.`,
        };
      }
      const rawDays = form.get(FREE_CANCEL_DAYS_FIELD);
      const days = typeof rawDays === "string" ? parseDaysInput(rawDays) : null;
      if (days === null) {
        return {
          ok: false,
          message: `Podaj, do ilu dni przed wydarzeniem odwołanie jest bezpłatne (liczba od ${FREE_CANCEL_DAYS_MIN} do ${FREE_CANCEL_DAYS_MAX}).`,
        };
      }
      update.no_show_fee_net = fee;
      update.free_cancel_days = days;
    }
  }

  if (form.has(INVOICE_MODE_FIELD)) {
    const mode = REGISTRATION_INVOICE_MODES.find((m) => m === form.get(INVOICE_MODE_FIELD));
    if (!mode) return { ok: false, message: "Wybierz, czy zbierać dane do faktury przy zapisie." };
    update.registration_invoice = mode;
  }

  return { ok: true, update };
}
