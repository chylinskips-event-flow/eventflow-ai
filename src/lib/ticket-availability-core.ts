// Sprzedane miejsca typu biletu do wyświetlenia — czysta logika (bez bazy), client-safe.
//
// Źródła, w kolejności ważności:
// 1. effective_sold z get_public_ticket_availability — quantity_sold minus wygasłe rezerwacje, czyli
//    dokładnie to, co sprawdza try_reserve_ticket_quantity przy zakupie (strona i kasa liczą to samo).
//    Dla typu bez limitu NULL (licznik nie jest prowadzony).
// 2. paid_quantity + active_pending_quantity z get_ticket_types_with_availability (panel organizatora
//    i odczyt przed migracją 20261231110000).
// 3. Surowy quantity_sold (obejmuje też wygasłe rezerwacje do nocnego sprzątania).

export type SoldCounters = {
  quantity_total: number | null;
  quantity_sold?: number | null;
  effective_sold?: number | null;
  paid_quantity?: number | null;
  active_pending_quantity?: number | null;
};

/** Zajęte miejsca typu biletu (sprzedane i aktywne rezerwacje). */
export function effectiveSold(tt: SoldCounters): number {
  if (typeof tt.effective_sold === "number") return tt.effective_sold;
  if (typeof tt.paid_quantity === "number") return tt.paid_quantity + (tt.active_pending_quantity ?? 0);
  return tt.quantity_sold ?? 0;
}
