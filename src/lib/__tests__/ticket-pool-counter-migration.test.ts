import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

// Statyczna kontrola migracji 20261231110000_ticket_pool_counter.sql (licznik puli biletów: przeliczenie,
// wyzwalacz przy włączeniu limitu, kontrola spójności, atomowe wygaszanie, dostępność publiczna).
// Zachowanie SQL sprawdza e2e/tests/44-ticket-pool.spec.ts na lokalnym Supabase; tu kontrakt,
// idempotentność i uprawnienia.

const migrations = join(process.cwd(), "supabase", "migrations");
const raw = readFileSync(join(migrations, "20261231110000_ticket_pool_counter.sql"), "utf8");
const sql = raw
  .replace(/--[^\n]*/g, "")
  .replace(/\s+/g, " ")
  .toLowerCase();

/** Treść funkcji (między $$ … $$) po nazwie. */
function body(name: string): string {
  const m = sql.match(new RegExp(`create or replace function public\\.${name}\\(.*?\\$\\$(.*?)\\$\\$;`));
  if (!m) throw new Error(`brak funkcji ${name}`);
  return m[1];
}

/** Nagłówek funkcji (od nazwy do $$). */
function header(name: string): string {
  const m = sql.match(new RegExp(`create or replace function public\\.${name}\\((.*?)\\$\\$`));
  if (!m) throw new Error(`brak funkcji ${name}`);
  return m[1];
}

const NEW_FUNCTIONS: [string, string][] = [
  ["ticket_pool_recount", "uuid"],
  ["ticket_types_recount_on_limit", ""],
  ["reconcile_ticket_pools", "uuid, boolean"],
  ["ticket_pool_events_to_reconcile", ""],
  ["expire_pending_orders", "int"],
  ["get_public_ticket_availability", "uuid"],
  ["cancel_pending_order_release", "uuid, text"],
  ["mark_paid_order_overbooked", "uuid"],
];

describe("migracja: licznik puli biletów", () => {
  it("lock_timeout na początku, RESET i przeładowanie schematu PostgREST na końcu", () => {
    expect(sql.trim().startsWith("set lock_timeout = '5s';")).toBe(true);
    expect(sql.trim().endsWith("reset lock_timeout; notify pgrst, 'reload schema';")).toBe(true);
  });

  it("idempotentna: IF NOT EXISTS, CREATE OR REPLACE, DROP TRIGGER IF EXISTS", () => {
    expect(sql).toContain("alter table public.ticket_types add column if not exists last_reserved_at timestamptz;");
    expect(sql).not.toMatch(/create function /);
    expect(sql).not.toMatch(/create table /);
    expect(sql).toContain("drop trigger if exists ticket_types_recount_on_limit on public.ticket_types;");
    expect(sql).not.toMatch(/\bdrop (table|function|index|column)\b/);
  });

  it("nowe funkcje: search_path = '' , bez dostępu PUBLIC/anon/authenticated, EXECUTE dla service_role", () => {
    for (const [name, args] of NEW_FUNCTIONS) {
      expect(header(name), name).toContain("set search_path = ''");
      expect(sql, name).toContain(`revoke all on function public.${name}(${args}) from public, anon, authenticated;`);
      expect(sql, name).toContain(`grant execute on function public.${name}(${args}) to service_role;`);
    }
  });

  it("SECURITY DEFINER tylko w funkcji wyzwalacza (przeliczenie musi widzieć wszystkie zamówienia)", () => {
    const definers = [...sql.matchAll(/create or replace function public\.([a-z_]+)\([^$]*?security definer/g)].map(
      (m) => m[1],
    );
    expect(definers).toEqual(["ticket_types_recount_on_limit"]);
  });

  it("funkcje puli tylko z serwera: rezerwacja, zwolnienie i stara dostępność bez anon", () => {
    for (const sig of [
      "try_reserve_ticket_quantity(uuid, int)",
      "unreserve_ticket_quantity(uuid, int)",
      "get_ticket_types_with_availability(uuid)",
    ]) {
      expect(sql).toContain(`revoke all on function public.${sig} from public, anon, authenticated;`);
      expect(sql).toContain(`grant execute on function public.${sig} to service_role;`);
    }
  });

  it("ticket_pool_recount: pending + paid minus anulowane bilety w paid (semantyka quantity_sold)", () => {
    const b = body("ticket_pool_recount");
    expect(b).toContain("o.status in ('pending', 'paid')");
    expect(b).toContain("t.status = 'cancelled' and o.status = 'paid'");
    // paid_overbooked, failed, cancelled i refunded nie zajmują puli.
    for (const s of ["paid_overbooked", "failed", "refunded", "o.status = 'cancelled'"]) {
      expect(b, s).not.toContain(s);
    }
    expect(b).toContain("greatest(0,");
  });

  it("try_reserve_ticket_quantity: definicja z 20261231… = 20260929210000 + last_reserved_at w obu UPDATE", () => {
    const prev = readFileSync(join(migrations, "20260929210000_tickets_lazy_expiry.sql"), "utf8")
      .replace(/--[^\n]*/g, "")
      .replace(/\s+/g, " ")
      .toLowerCase();
    const prevBody = prev.match(/create or replace function public\.try_reserve_ticket_quantity\(.*?\$\$(.*?)\$\$;/)![1];
    const now = body("try_reserve_ticket_quantity");
    expect(now.match(/last_reserved_at = now\(\)/g)).toHaveLength(2);
    expect(now.replace(/, last_reserved_at = now\(\)/g, "")).toBe(prevBody);
  });

  it("wyzwalacz: tylko przy włączeniu limitu (NULL → N), przed zapisem, przelicza licznik", () => {
    expect(sql).toContain(
      "create trigger ticket_types_recount_on_limit before update of quantity_total on public.ticket_types for each row when (old.quantity_total is null and new.quantity_total is not null) execute function public.ticket_types_recount_on_limit();",
    );
    expect(body("ticket_types_recount_on_limit")).toContain("new.quantity_sold := public.ticket_pool_recount(new.id);");
  });

  it("reconcile: korekta w górę zawsze, w dół po 5 min od rezerwacji; blokady po id ze SKIP LOCKED; raport bez blokad", () => {
    const b = body("reconcile_ticket_pools");
    expect(b).toContain("coalesce(tt.last_reserved_at, tt.updated_at) as touched_at");
    expect(b).toContain("where tt.quantity_total is not null");
    expect(b).toContain("order by tt.id'");
    expect(b).toContain("case when p_fix then ' for update of tt skip locked' else '' end");
    expect(b).toContain(
      "fixed := p_fix and ( v_recount > r.quantity_sold or r.touched_at is null or r.touched_at < now() - interval '5 minutes' );",
    );
    expect(b).toContain("continue when v_recount = r.quantity_sold;");
    expect(header("reconcile_ticket_pools")).toContain("p_event_id uuid default null, p_fix boolean default true");
  });

  it("expire_pending_orders: filtr crona (p24_%), SKIP LOCKED, typy blokowane po id, licznik nie spada poniżej 0", () => {
    const b = body("expire_pending_orders");
    expect(b).toContain("o.status = 'pending'");
    expect(b).toContain("o.created_at < now() - interval '20 minutes'");
    expect(b).toContain("o.p24_session_id like 'p24_%'");
    expect(b).toContain("for update of o skip locked");
    expect(b).toMatch(/order by tt\.id for update of tt;/);
    expect(b.indexOf("for update of tt")).toBeLessThan(b.indexOf("update public.orders"));
    expect(b).toContain("set status = 'cancelled'");
    expect(b).toContain("quantity_sold = greatest(0, tt.quantity_sold - s.qty)");
    expect(b).toContain("least(coalesce(p_limit, 500), 5000)");
  });

  it("cancel_pending_order_release: tylko pending, blokady zamówienie → typy po id, anulowanie i zwolnienie w jednej funkcji", () => {
    const b = body("cancel_pending_order_release");
    expect(header("cancel_pending_order_release")).toContain("p_order_id uuid, p_p24_order_id text default null");
    expect(header("cancel_pending_order_release")).toContain("returns int");
    expect(b).toContain("where o.id = p_order_id for update;");
    expect(b).toContain("if not found or v_status <> 'pending' then return -1; end if;");
    expect(b).toMatch(/order by tt\.id for update of tt;/);
    // Kolejność blokad jak w expire_pending_orders / confirm_paid_order: zamówienie, potem typy.
    expect(b.indexOf("for update;")).toBeLessThan(b.indexOf("for update of tt"));
    expect(b.indexOf("for update of tt")).toBeLessThan(b.indexOf("update public.orders"));
    expect(b).toContain("set status = 'cancelled', p24_order_id = coalesce(p_p24_order_id, o.p24_order_id)");
    expect(b).toContain("quantity_sold = greatest(0, tt.quantity_sold - s.qty)");
    // Wszystkie pozycje (także typy bez limitu) — jak dotychczasowa pętla unreserve w webhooku.
    expect(b).not.toContain("quantity_total");
  });

  it("mark_paid_order_overbooked: tylko paid bez biletów, status i zwolnienie miejsc w jednej funkcji", () => {
    const b = body("mark_paid_order_overbooked");
    expect(header("mark_paid_order_overbooked")).toContain("returns int");
    expect(b).toContain("where o.id = p_order_id for update;");
    expect(b).toContain(
      "if not found or v_status <> 'paid' or exists (select 1 from public.tickets t where t.order_id = p_order_id) then return -1; end if;",
    );
    expect(b.indexOf("for update;")).toBeLessThan(b.indexOf("for update of tt"));
    expect(b.indexOf("for update of tt")).toBeLessThan(b.indexOf("update public.orders"));
    expect(b).toContain("set status = 'paid_overbooked'");
    expect(b).toContain("quantity_sold = greatest(0, tt.quantity_sold - s.qty)");
  });

  it("dostępność publiczna: effective_sold = quantity_sold − wygasłe pending (warunek z try_reserve), NULL bez limitu", () => {
    const b = body("get_public_ticket_availability");
    expect(b).toContain("when tt.quantity_total is null then null");
    expect(b).toContain("greatest(0, tt.quantity_sold - coalesce((");
    expect(b).toContain("o.status = 'pending' and o.created_at < now() - interval '20 minutes'");
    expect(b).toContain("where tt.event_id = p_event_id order by tt.position");
    // Kolumny jak w dotychczasowym RPC (typ TicketType) + effective_sold, bez paid/active_pending.
    const h = header("get_public_ticket_availability");
    for (const col of ["quantity_sold int", "sales_start timestamptz", "\"position\" int", "enabled boolean", "effective_sold int"]) {
      expect(h, col).toContain(col);
    }
    expect(h).not.toContain("paid_quantity");
  });

  it("jednorazowa korekta: aktywne wydarzenia, ta sama reguła co cron (reconcile z p_fix)", () => {
    expect(sql).toMatch(
      /do \$\$ .*for v_event in select x\.event_id from public\.ticket_pool_events_to_reconcile\(\) x loop .*public\.reconcile_ticket_pools\(v_event, true\)/,
    );
    const events = body("ticket_pool_events_to_reconcile");
    expect(events).toContain("e.deleted_at is null");
    expect(events).toContain("e.ends_at is null or e.ends_at > now() - interval '1 day'");
  });

  it("bez kasowania danych", () => {
    expect(sql).not.toMatch(/\b(delete from|truncate|insert into)\b/);
  });
});
