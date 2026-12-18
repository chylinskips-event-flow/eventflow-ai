import { beforeEach, describe, expect, it, vi } from "vitest";

// Dostępność biletów z jednego licznika: effective_sold (jak w kasie) ma pierwszeństwo, stare RPC
// jako zapas przed migracją, API i asystent AI pokazują wartość efektywną pod dotychczasowymi nazwami.

type Res = { data: unknown; error: { code?: string } | null };
const db = {
  rpc: {} as Record<string, (args: Record<string, unknown>) => Res>,
  calls: [] as string[],
};
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    rpc: async (fn: string, args: Record<string, unknown>) => {
      db.calls.push(fn);
      return db.rpc[fn]?.(args) ?? { data: null, error: { code: "PGRST202" } };
    },
  }),
}));

const tickets = await import("@/lib/tickets");
const { effectiveSold } = await import("@/lib/ticket-availability-core");
const { ticketLinkNote } = await import("@/lib/external-site");
const { isTransientDbError } = await import("@/lib/db-errors");

type TT = import("@/lib/tickets").TicketType;
const tt = (over: Partial<TT> = {}): TT => ({
  id: "tt1",
  event_id: "ev1",
  name: "Standard",
  description: null,
  price: 0,
  currency: "PLN",
  quantity_total: 10,
  quantity_sold: 0,
  sales_start: null,
  sales_end: null,
  position: 0,
  enabled: true,
  created_at: "2026-12-01T00:00:00Z",
  updated_at: "2026-12-01T00:00:00Z",
  ...over,
});

beforeEach(() => {
  db.rpc = {};
  db.calls = [];
});

describe("effectiveSold / isTicketTypeSoldOut / availableQuantity", () => {
  it("effective_sold ma pierwszeństwo przed paid + active_pending i surowym licznikiem", () => {
    const t = tt({ quantity_sold: 10, effective_sold: 7, paid_quantity: 9, active_pending_quantity: 1 });
    expect(effectiveSold(t)).toBe(7);
    expect(tickets.isTicketTypeSoldOut(t)).toBe(false);
    expect(tickets.availableQuantity(t)).toBe(3);
  });

  it("bez effective_sold: paid + active_pending (panel i odczyt przed migracją)", () => {
    const t = tt({ quantity_sold: 10, paid_quantity: 6, active_pending_quantity: 2 });
    expect(effectiveSold(t)).toBe(8);
    expect(tickets.availableQuantity(t)).toBe(2);
  });

  it("effective_sold = null (typ bez limitu w nowym RPC): dalsze źródła; bez limitu nigdy wyprzedany", () => {
    const t = tt({ quantity_total: null, quantity_sold: 40, effective_sold: null });
    expect(effectiveSold(t)).toBe(40);
    expect(tickets.isTicketTypeSoldOut(t)).toBe(false);
    expect(tickets.availableQuantity(t)).toBeNull();
  });

  it("tylko surowy licznik: jak dotąd", () => {
    const t = tt({ quantity_sold: 10 });
    expect(tickets.isTicketTypeSoldOut(t)).toBe(true);
    expect(tickets.availableQuantity(t)).toBe(0);
  });

  it("wyprzedanie przy effective_sold = limit; nadmiar nie daje ujemnej dostępności", () => {
    expect(tickets.isTicketTypeSoldOut(tt({ effective_sold: 10 }))).toBe(true);
    expect(tickets.availableQuantity(tt({ effective_sold: 12 }))).toBe(0);
  });

  it("link do kasy na stronie organizatora: „wyprzedany” według effective_sold", () => {
    const now = new Date("2026-12-17T12:00:00Z");
    expect(ticketLinkNote(tt({ effective_sold: 10, paid_quantity: 0 }), true, now)).toEqual({ kind: "sold_out" });
    expect(ticketLinkNote(tt({ effective_sold: 9, quantity_sold: 10 }), true, now)).toBeNull();
    expect(ticketLinkNote(tt({ paid_quantity: 9, active_pending_quantity: 1 }), true, now)).toEqual({ kind: "sold_out" });
  });

  it("reportedSold (API, asystent AI): typ z limitem — wartość efektywna; bez limitu — quantity_sold", () => {
    expect(tickets.reportedSold(tt({ quantity_sold: 12, effective_sold: 9 }))).toBe(9);
    expect(tickets.reportedSold(tt({ quantity_total: null, quantity_sold: 4, effective_sold: null }))).toBe(4);
    expect(tickets.reportedSold(tt({ quantity_sold: 12, paid_quantity: 5, active_pending_quantity: 1 }))).toBe(6);
  });
});

describe("getPublicTicketTypes (świeży odczyt kasy)", () => {
  it("nowe RPC get_public_ticket_availability; wyłączone i poza oknem sprzedaży odfiltrowane", async () => {
    const past = new Date(Date.now() - 86_400_000).toISOString();
    const future = new Date(Date.now() + 86_400_000).toISOString();
    db.rpc.get_public_ticket_availability = (args) => {
      expect(args).toEqual({ p_event_id: "ev1" });
      return {
        data: [
          tt({ id: "a", effective_sold: 3 }),
          tt({ id: "off", enabled: false }),
          tt({ id: "later", sales_start: future }),
          tt({ id: "ended", sales_end: past }),
        ],
        error: null,
      };
    };
    const types = await tickets.getPublicTicketTypes("ev1");
    expect(types.map((t) => t.id)).toEqual(["a"]);
    expect(types[0].effective_sold).toBe(3);
    expect(db.calls).toEqual(["get_public_ticket_availability"]);
  });

  it("brak nowej funkcji w bazie (migracja niewgrana): dotychczasowe RPC", async () => {
    db.rpc.get_public_ticket_availability = () => ({ data: null, error: { code: "42883" } });
    db.rpc.get_ticket_types_with_availability = () => ({
      data: [tt({ paid_quantity: 10, active_pending_quantity: 0 })],
      error: null,
    });
    const types = await tickets.getPublicTicketTypes("ev1");
    expect(db.calls).toEqual(["get_public_ticket_availability", "get_ticket_types_with_availability"]);
    expect(tickets.isTicketTypeSoldOut(types[0])).toBe(true);
  });

  it("inny błąd bazy: TransientDbError, bez odczytu zapasowego (nie „brak biletów”)", async () => {
    db.rpc.get_public_ticket_availability = () => ({ data: null, error: { code: "57014" } });
    const err = await tickets.getPublicTicketTypes("ev1").catch((e) => e);
    expect(isTransientDbError(err)).toBe(true);
    expect(db.calls).toEqual(["get_public_ticket_availability"]);
  });

  it("readTicketTypesWithAvailability zwraca też wyłączone typy (API), błąd bez wyjątku", async () => {
    db.rpc.get_public_ticket_availability = () => ({ data: [tt({ enabled: false })], error: null });
    expect((await tickets.readTicketTypesWithAvailability("ev1")).data).toHaveLength(1);
    db.rpc.get_public_ticket_availability = () => ({ data: null, error: { code: "57014" } });
    expect(await tickets.readTicketTypesWithAvailability("ev1")).toEqual({ data: null, error: { code: "57014" } });
  });
});
