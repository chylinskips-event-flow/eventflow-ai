import { formatDateTime } from "@/lib/format";
import { formatNip, invoiceAddressLines, invoiceBuyerTypeLabel } from "@/lib/invoice-request-core";
import { formatFeeNet, type ChargeReason } from "@/lib/no-show-core";
import type { NoShowCharge } from "@/lib/registration-terms";

// Lista „Nieobecni do obciążenia” w widoku panelu i w eksporcie CSV — czysta logika.
// Eventro nie wystawia faktur: organizator robi to w swoim programie księgowym.

export const CHARGE_REASON_LABEL: Record<ChargeReason, string> = {
  no_show: "Nie przyszedł(-a)",
  late_cancel: "Odwołanie po terminie",
};

const CHARGE_STATE_LABEL: Record<NoShowCharge["state"], string> = {
  to_charge: "do obciążenia",
  waived: "zwolniony(-a) z opłaty",
  invoiced: "faktura wystawiona",
};

/** Pozycja listy przygotowana na serwerze (gotowe daty, kwoty i NIP). */
export type ChargeView = {
  attendeeId: string;
  name: string;
  email: string;
  company: string | null;
  reason: ChargeReason;
  cancelledAt: string | null;
  feeLabel: string;
  state: NoShowCharge["state"];
  waivedAt: string | null;
  invoicedAt: string | null;
  acceptedAt: string | null;
  termsText: string | null;
  invoice: {
    typeLabel: string;
    name: string;
    nip: string | null;
    addressLines: string[];
    email: string;
  } | null;
};

export function chargeView(c: NoShowCharge, timeZone: string | null): ChargeView {
  const d = c.terms.invoiceData;
  return {
    attendeeId: c.attendeeId,
    name: [c.firstName, c.lastName].filter(Boolean).join(" ") || "–",
    email: c.email ?? "",
    company: c.company,
    reason: c.reason,
    cancelledAt: formatDateTime(c.cancelledAt, timeZone),
    feeLabel: formatFeeNet(c.terms.feeNet, c.terms.currency),
    state: c.state,
    waivedAt: formatDateTime(c.terms.feeWaivedAt, timeZone),
    invoicedAt: formatDateTime(c.terms.feeInvoicedAt, timeZone),
    acceptedAt: formatDateTime(c.terms.acceptedAt, timeZone),
    termsText: c.terms.termsText,
    invoice: d
      ? {
          typeLabel: invoiceBuyerTypeLabel(d.type),
          name: d.name,
          nip: d.nip ? formatNip(d.nip) : null,
          addressLines: invoiceAddressLines(d),
          email: d.email,
        }
      : null,
  };
}

export const NO_SHOW_CSV_HEADER = [
  "Imię",
  "Nazwisko",
  "E-mail uczestnika",
  "Powód",
  "Data odwołania",
  "Kwota netto",
  "Waluta",
  "Rodzaj nabywcy",
  "Nabywca",
  "NIP",
  "Ulica i numer",
  "Kod pocztowy",
  "Miasto",
  "Kraj",
  "E-mail do faktury",
  "Akceptacja warunków",
  "Status",
  "Faktura wystawiona",
];

/**
 * Wiersze eksportu. Osoby zwolnione z opłaty pomijamy (nie wystawia się im faktury, więc ich dane
 * nie muszą trafiać do programu księgowego). Neutralizację formuł robi toExcelCsv.
 */
export function noShowCsvRows(charges: NoShowCharge[], timeZone: string | null): string[][] {
  return charges
    .filter((c) => c.state !== "waived")
    .map((c) => {
      const d = c.terms.invoiceData;
      return [
        c.firstName ?? "",
        c.lastName ?? "",
        c.email ?? "",
        CHARGE_REASON_LABEL[c.reason],
        formatDateTime(c.cancelledAt, timeZone) ?? "",
        (c.terms.feeNet / 100).toFixed(2).replace(".", ","),
        c.terms.currency,
        d ? invoiceBuyerTypeLabel(d.type) : "",
        d?.name ?? "",
        d?.nip ? formatNip(d.nip) : "",
        d?.street ?? "",
        d?.postal_code ?? "",
        d?.city ?? "",
        d?.country ?? "",
        d?.email ?? "",
        formatDateTime(c.terms.acceptedAt, timeZone) ?? "",
        CHARGE_STATE_LABEL[c.state],
        formatDateTime(c.terms.feeInvoicedAt, timeZone) ?? "",
      ];
    });
}
