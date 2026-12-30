import {
  formatNip,
  invoiceAddressLines,
  invoiceBuyerTypeLabel,
  isInvoiceableOrderStatus,
  parseStoredInvoiceData,
} from "@/lib/invoice-request-core";
import type { OrderWithItems } from "@/lib/tickets";
import type { OrderInvoiceView } from "./orders-panel";

// Zakładka „Zamówienia”: prośby o fakturę w widoku panelu (czysta logika, testowana jednostkowo).

/**
 * Lista najnowszych zamówień uzupełniona o starsze opłacone z prośbą o fakturę (bez dubli),
 * najnowsze na górze.
 */
export function mergeInvoiceOrders(orders: OrderWithItems[], invoiceOrders: OrderWithItems[]): OrderWithItems[] {
  const ids = new Set(orders.map((o) => o.id));
  const extra = invoiceOrders.filter((o) => !ids.has(o.id));
  if (extra.length === 0) return orders;
  return [...orders, ...extra].sort((a, b) => b.created_at.localeCompare(a.created_at));
}

/**
 * Dane do faktury do panelu: tylko zamówienia płatne i opłacone (INVOICEABLE_ORDER_STATUSES) z prośbą
 * o fakturę. Porzucone, nieudane i oczekujące płatności też mają invoice_data — nie pokazujemy
 * ich NIP-u ani adresu (minimalizacja danych, brak ryzyka faktury za nieopłacone zamówienie).
 */
export function invoiceView(o: OrderWithItems, fmt: Intl.DateTimeFormat): OrderInvoiceView | null {
  if (o.total_amount <= 0 || !isInvoiceableOrderStatus(o.status)) return null;
  const d = parseStoredInvoiceData(o.invoice_data);
  if (!d) return null;
  // Kolumna z migracji 20261231150000 — przed nią brak w wyniku select("*").
  const issued = o.invoice_issued_at ?? null;
  return {
    typeLabel: invoiceBuyerTypeLabel(d.type),
    name: d.name,
    nip: d.nip ? formatNip(d.nip) : null,
    addressLines: invoiceAddressLines(d),
    email: d.email,
    issuedAt: issued ? fmt.format(new Date(issued)) : null,
  };
}
