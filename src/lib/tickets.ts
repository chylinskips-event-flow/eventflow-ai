import { createAdminClient } from "@/lib/supabase/admin";
import { isMissingDbFunction, throwIfDbError } from "@/lib/db-errors";
import { selectAllById } from "@/lib/paginate";
import { orderReservationHeld } from "@/lib/checkout-core";
import { effectiveSold } from "@/lib/ticket-availability-core";

// ---- Types ---------------------------------------------------------------

export type TicketType = {
  id: string;
  event_id: string;
  name: string;
  description: string | null;
  price: number;           // grosze (PLN*100); 0 = free
  currency: string;
  quantity_total: number | null;  // null = unlimited
  quantity_sold: number;          // internal counter (paid + all pending incl. expired)
  sales_start: string | null;
  sales_end: string | null;
  position: number;
  enabled: boolean;
  created_at: string;
  updated_at: string;
  // Enriched by get_ticket_types_with_availability RPC — used for accurate display.
  // paid_quantity + active_pending_quantity = effective_sold (expired pending excluded).
  paid_quantity?: number;
  active_pending_quantity?: number;
  /**
   * Z get_public_ticket_availability: quantity_sold minus wygasłe rezerwacje (ten sam warunek co
   * try_reserve_ticket_quantity). null = typ bez limitu. Ma pierwszeństwo przed paid + active_pending.
   */
  effective_sold?: number | null;
};

export type DiscountKind = "percent" | "amount";

export type DiscountCode = {
  id: string;
  event_id: string;
  code: string;
  kind: DiscountKind;
  value: number;           // percent 0-100 or grosze
  max_uses: number | null;
  uses_count: number;
  valid_from: string | null;
  valid_until: string | null;
  ticket_type_id: string | null;
  enabled: boolean;
  created_at: string;
  updated_at: string;
};

export type OrderStatus = "pending" | "paid" | "paid_overbooked" | "failed" | "cancelled" | "refunded";

export type Order = {
  id: string;
  event_id: string;
  buyer_name: string;
  buyer_first_name: string | null;
  buyer_last_name: string | null;
  buyer_email: string;
  marketing_consent: boolean;
  invoice_data: Record<string, unknown> | null;
  /** Oznaczenie „Faktura wystawiona” (migracja 20261231150000; wcześniej brak w wyniku). */
  invoice_issued_at?: string | null;
  status: OrderStatus;
  total_amount: number;
  currency: string;
  p24_session_id: string;
  p24_token: string | null;
  p24_order_id: string | null;
  discount_code_id: string | null;
  created_at: string;
  paid_at: string | null;
};

export type OrderItem = {
  id: string;
  order_id: string;
  ticket_type_id: string;
  quantity: number;
  unit_price: number;
  line_total: number;
};

export type TicketStatus = "valid" | "cancelled" | "refunded";

export type Ticket = {
  id: string;
  order_id: string;
  ticket_type_id: string;
  event_id: string;
  holder_name: string;
  holder_email: string;
  ticket_token: string;
  attendee_id: string | null;
  status: TicketStatus;
  created_at: string;
};

// ---- Helpers -------------------------------------------------------------

export function formatPrice(grosze: number, currency = "PLN"): string {
  if (grosze === 0) return "Bezpłatny";
  return `${(grosze / 100).toFixed(2).replace(".", ",")} ${currency}`;
}

export function isFree(price: number): boolean {
  return price === 0;
}

/**
 * Czy typ biletu może być sprzedawany przy obecnym planie organizatora. Płatny typ bez funkcji
 * „bilety płatne” (np. po zmianie planu na niższy) jest pokazywany jako niedostępny — kasa i tak
 * odrzuciłaby zakup. Organizator może go dalej edytować i wyłączyć.
 */
export function isTicketTypeSellable(tt: { price: number }, paidTicketsAllowed: boolean): boolean {
  return tt.price === 0 || paidTicketsAllowed;
}

/** Whether a ticket type is currently available for purchase. */
export function isTicketTypeAvailable(tt: TicketType): boolean {
  if (!tt.enabled) return false;
  const now = new Date();
  if (tt.sales_start && new Date(tt.sales_start) > now) return false;
  if (tt.sales_end && new Date(tt.sales_end) < now) return false;
  return true;
}

// Zajęte miejsca: effective_sold (jak w kasie), potem paid + active_pending, na końcu quantity_sold
// (może chwilowo zawyżać, bo obejmuje wygasłe rezerwacje do nocnego sprzątania).
export function isTicketTypeSoldOut(tt: TicketType): boolean {
  if (tt.quantity_total === null) return false;
  return effectiveSold(tt) >= tt.quantity_total;
}

export function availableQuantity(tt: TicketType): number | null {
  if (tt.quantity_total === null) return null;
  return Math.max(0, tt.quantity_total - effectiveSold(tt));
}

// ---- Data access (service_role only) ------------------------------------

/** All ticket types for an event (organizer view). Includes paid/pending breakdown. */
export async function getTicketTypes(eventId: string): Promise<TicketType[]> {
  const supabase = createAdminClient();
  const { data } = await supabase.rpc("get_ticket_types_with_availability", {
    p_event_id: eventId,
  });
  return (data ?? []) as TicketType[];
}

/**
 * Czy wydarzenie prowadzi zapisy przez bilety (choć jeden włączony typ, bez względu na okno
 * sprzedaży). Wtedy darmowa rejestracja /register jest zamknięta — inaczej omijałaby płatność
 * i pulę miejsc.
 */
export async function eventUsesTickets(eventId: string): Promise<boolean> {
  const { count, error } = await createAdminClient()
    .from("ticket_types")
    .select("id", { count: "exact", head: true })
    .eq("event_id", eventId)
    .eq("enabled", true);
  // Błąd bazy nie może znaczyć „bez biletów” — inaczej darmowa rejestracja omija płatność.
  throwIfDbError("ticket_types", error);
  return (count ?? 0) > 0;
}

export const TICKETS_ONLY_MESSAGE =
  "Na to wydarzenie obowiązują bilety. Wybierz bilet na stronie wydarzenia.";

/**
 * Wszystkie typy biletów wydarzenia (także wyłączone) z effective_sold — get_public_ticket_availability:
 * koszt zależy od liczby oczekujących zamówień, nie od sprzedaży. Bez tej funkcji w bazie (migracja
 * 20261231110000 niewgrana) — dotychczasowe get_ticket_types_with_availability (paid + active_pending).
 * Błąd bazy zwracany, nie rzucany (wywołujący decyduje).
 */
export async function readTicketTypesWithAvailability(
  eventId: string,
): Promise<{ data: TicketType[] | null; error: { code?: string | null } | null }> {
  const supabase = createAdminClient();
  const fresh = await supabase.rpc("get_public_ticket_availability", { p_event_id: eventId });
  if (!isMissingDbFunction(fresh.error)) {
    return { data: (fresh.data as TicketType[] | null) ?? null, error: fresh.error };
  }
  const legacy = await supabase.rpc("get_ticket_types_with_availability", { p_event_id: eventId });
  return { data: (legacy.data as TicketType[] | null) ?? null, error: legacy.error };
}

/** Typy włączone, bez filtra okna sprzedaży (zależy od czasu — liczy się po odczycie, także z cache). */
export async function readEnabledTicketTypes(eventId: string): Promise<TicketType[]> {
  const { data, error } = await readTicketTypesWithAvailability(eventId);
  // Błąd bazy to nie „brak biletów w sprzedaży”.
  throwIfDbError("ticket availability", error);
  return (data ?? []).filter((tt) => tt.enabled);
}

/** Typy włączone w oknie sprzedaży (do wyświetlenia). */
export function filterTicketTypesOnSale(types: TicketType[], now: Date = new Date()): TicketType[] {
  return types.filter(
    (tt) =>
      tt.enabled &&
      (tt.sales_start == null || new Date(tt.sales_start) <= now) &&
      (tt.sales_end == null || new Date(tt.sales_end) >= now),
  );
}

/**
 * Enabled types within their sale window — świeży odczyt (kasa). Strona wydarzenia czyta przez krótki
 * cache: getPublicTicketTypesCached z public-event-cache.ts.
 */
export async function getPublicTicketTypes(eventId: string): Promise<TicketType[]> {
  return filterTicketTypesOnSale(await readEnabledTicketTypes(eventId));
}

/**
 * Liczba sprzedanych do API i asystenta AI (pola „quantity_sold” / „sold” zostają dla zgodności):
 * typ z limitem — zajęte miejsca jak w kasie; typ bez limitu — dotychczasowy quantity_sold.
 */
export function reportedSold(tt: TicketType): number {
  return tt.quantity_total === null ? (tt.quantity_sold ?? 0) : effectiveSold(tt);
}

export async function getDiscountCodes(eventId: string): Promise<DiscountCode[]> {
  const supabase = createAdminClient();
  const { data } = await supabase
    .from("discount_codes")
    .select("*")
    .eq("event_id", eventId)
    .order("created_at", { ascending: false });
  return (data ?? []) as DiscountCode[];
}

export async function getOrders(
  eventId: string,
  limit = 100,
): Promise<Order[]> {
  const supabase = createAdminClient();
  const { data } = await supabase
    .from("orders")
    .select("*")
    .eq("event_id", eventId)
    .order("created_at", { ascending: false })
    .limit(limit);
  return (data ?? []) as Order[];
}

export type OrderWithItems = Order & {
  order_items: Pick<OrderItem, "ticket_type_id" | "quantity" | "unit_price" | "line_total">[];
};

/** Zamówienia wydarzenia z pozycjami (zakładka „Zamówienia” w panelu organizatora), najnowsze na górze. */
export async function getEventOrdersWithItems(
  eventId: string,
  limit = 500,
): Promise<OrderWithItems[]> {
  const supabase = createAdminClient();
  const { data, error } = await supabase
    .from("orders")
    .select("*, order_items(ticket_type_id, quantity, unit_price, line_total)")
    .eq("event_id", eventId)
    .order("created_at", { ascending: false })
    .limit(limit);
  if (error) console.error("[orders] list failed:", error.message);
  return (data ?? []).map((o) => ({ ...o, order_items: o.order_items ?? [] })) as OrderWithItems[];
}

/** Liczby z KOMPLETU zamówień wydarzenia (kafelki „Zamówienia”, pulpit, raport) — niezależne od limitu listy. */
export type EventOrderStats = {
  /** Wszystkie zamówienia wydarzenia (każdy status). */
  total: number;
  /** Opłacone (także „opłacone bez miejsca”). */
  paidOrders: number;
  /** Przychód z opłaconych, w groszach. */
  revenue: number;
  /** Bilety w opłaconych zamówieniach (tylko gdy pobrano pozycje: `withItems`). */
  paidTickets: number;
  /** Oczekujące z aktywną rezerwacją. */
  held: number;
  /** Oczekujące po czasie rezerwacji (porzucone). */
  expired: number;
  overbooked: number;
  refunded: number;
};

export type OrderStatRow = {
  id: string;
  status: string;
  total_amount: number | null;
  created_at: string | null;
  order_items?: { quantity: number }[] | null;
};

/** Zliczenia z wierszy zamówień (czysta logika). */
export function summarizeOrders(rows: OrderStatRow[], now: number = Date.now()): EventOrderStats {
  const s: EventOrderStats = { total: 0, paidOrders: 0, revenue: 0, paidTickets: 0, held: 0, expired: 0, overbooked: 0, refunded: 0 };
  for (const o of rows) {
    s.total += 1;
    if (o.status === "paid" || o.status === "paid_overbooked") {
      s.paidOrders += 1;
      s.revenue += o.total_amount ?? 0;
      for (const i of o.order_items ?? []) s.paidTickets += i.quantity ?? 0;
      if (o.status === "paid_overbooked") s.overbooked += 1;
    } else if (o.status === "pending") {
      if (orderReservationHeld(o, now)) s.held += 1;
      else s.expired += 1;
    } else if (o.status === "refunded") s.refunded += 1;
  }
  return s;
}

/**
 * Statystyki zamówień z kompletu wierszy (keyset po id, tylko potrzebne kolumny) — PostgREST ucina
 * każdy odczyt do 1000 wierszy, więc liczenie z listy dawało zaniżony przychód od 1001. zamówienia.
 * `withItems` dociąga ilości z pozycji (liczba opłaconych biletów). Błąd bazy → TransientDbError.
 */
export async function getEventOrderStats(
  eventId: string,
  opts: { withItems?: boolean; now?: number } = {},
): Promise<EventOrderStats> {
  const supabase = createAdminClient();
  const columns = opts.withItems
    ? "id, status, total_amount, created_at, order_items(quantity)"
    : "id, status, total_amount, created_at";
  const rows = await selectAllById<OrderStatRow>("order stats", (after, size) => {
    let q = supabase.from("orders").select(columns).eq("event_id", eventId);
    if (after != null) q = q.gt("id", after);
    return q.order("id", { ascending: true }).limit(size) as unknown as PromiseLike<{
      data: OrderStatRow[] | null;
      error: { code?: string | null } | null;
    }>;
  });
  return summarizeOrders(rows, opts.now);
}

export async function getOrderWithItems(
  orderId: string,
): Promise<{ order: Order; items: OrderItem[] } | null> {
  const supabase = createAdminClient();
  const { data: order } = await supabase
    .from("orders")
    .select("*")
    .eq("id", orderId)
    .maybeSingle();
  if (!order) return null;
  const { data: items } = await supabase
    .from("order_items")
    .select("*")
    .eq("order_id", orderId);
  return { order: order as Order, items: (items ?? []) as OrderItem[] };
}

export async function getTicketsByOrder(orderId: string): Promise<Ticket[]> {
  const supabase = createAdminClient();
  const { data } = await supabase
    .from("tickets")
    .select("*")
    .eq("order_id", orderId);
  return (data ?? []) as Ticket[];
}
