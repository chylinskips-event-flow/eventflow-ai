import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

// Statyczna kontrola migracji 20261231160000_no_show_fee.sql: ustawienia wydarzenia z wartościami
// domyślnymi „wyłączone”, tabela warunków tylko dla service_role, zapis i odwołanie w jednej transakcji.

const sql = readFileSync(join(process.cwd(), "supabase", "migrations", "20261231160000_no_show_fee.sql"), "utf8")
  .replace(/--[^\n]*/g, "")
  .replace(/\s+/g, " ")
  .toLowerCase()
  .trim();

function part(name: string, group: 1 | 2): string {
  const m = sql.match(new RegExp(`create or replace function public\\.${name}\\((.*?)\\$\\$(.*?)\\$\\$;`));
  if (!m) throw new Error(`brak funkcji ${name}`);
  return m[group];
}
const header = (name: string) => part(name, 1);
const body = (name: string) => part(name, 2);

const FUNCTIONS = ["clear_attendee_cancelled_at", "set_registration_terms_approved_at", "register_attendee_with_terms", "cancel_attendee_registration"];

describe("migracja: opłata za nieobecność", () => {
  it("lock_timeout na początku, zdjęty przed odświeżeniem schematu PostgREST", () => {
    expect(sql.startsWith("set lock_timeout = '5s';")).toBe(true);
    expect(sql.endsWith("reset lock_timeout; notify pgrst, 'reload schema';")).toBe(true);
  });

  it("idempotentna: IF NOT EXISTS, CREATE OR REPLACE, DROP tylko z IF EXISTS", () => {
    expect(sql).not.toMatch(/add column (?!if not exists)/);
    expect(sql).not.toMatch(/create (table|index) (?!if not exists)/);
    expect(sql).not.toMatch(/create function /);
    expect(sql).not.toMatch(/\bdrop (trigger|constraint) (?!if exists)/);
  });

  it("domyślnie funkcja wyłączona, wartości ograniczone przez CHECK", () => {
    expect(sql).toContain("add column if not exists no_show_fee_net integer constraint");
    expect(sql).toContain("check (no_show_fee_net >= 100 and no_show_fee_net <= 1000000)");
    expect(sql).toContain("add column if not exists free_cancel_days integer not null default 3");
    expect(sql).toContain("check (free_cancel_days >= 1 and free_cancel_days <= 60)");
    expect(sql).toContain("add column if not exists registration_invoice text not null default 'off'");
    expect(sql).toContain("check (registration_invoice in ('off', 'optional', 'required'))");
  });

  it("tabela warunków: RLS bez polityk, tylko service_role, usuwana razem z uczestnikiem", () => {
    expect(sql).toContain("references public.attendees (id) on delete cascade");
    expect(sql).toContain("alter table public.attendee_registration_terms enable row level security;");
    expect(sql).toContain("revoke all on table public.attendee_registration_terms from public, anon, authenticated;");
    expect(sql).toContain("grant all on table public.attendee_registration_terms to service_role;");
    expect(sql).not.toContain("create policy");
  });

  it("opłata bez zapisanej akceptacji i treści jest niemożliwa", () => {
    expect(sql).toContain(
      "check (fee_net is null or (fee_net > 0 and accepted_at is not null and terms_text is not null and terms_text <> ''))",
    );
  });

  it("funkcje: pusty search_path, tylko service_role; security definer wyłącznie w wyzwalaczu zatwierdzenia", () => {
    for (const f of FUNCTIONS) {
      expect(header(f), f).toContain("set search_path = ''");
      // Organizator zatwierdza własną sesją, a tabela warunków jest tylko dla service_role.
      expect(header(f).includes("security definer"), f).toBe(f === "set_registration_terms_approved_at");
      expect(sql, f).toMatch(new RegExp(`revoke all on function public\\.${f}\\([^)]*(\\[\\][^)]*)?\\) from public, anon, authenticated;`));
    }
    expect(sql).toContain("grant execute on function public.cancel_attendee_registration(uuid, uuid) to service_role;");
    expect(sql).toMatch(/grant execute on function public\.register_attendee_with_terms\([^)]*\) to service_role;/);
  });

  it("sygnatura w REVOKE i GRANT zgodna z parametrami funkcji zapisu", () => {
    const params = header("register_attendee_with_terms").split(") returns")[0];
    const types = params.split(",").map((p) => p.trim().split(/\s+/).slice(1).join(" "));
    expect(sql).toContain(`grant execute on function public.register_attendee_with_terms(${types.join(", ")}) to service_role;`);
  });

  it("chwila zatwierdzenia: przy zapisie bez akceptacji organizatora i przy każdym zatwierdzeniu", () => {
    expect(body("register_attendee_with_terms")).toContain("case when p_status = 'approved' then pg_catalog.now() end");
    expect(sql).toContain("after update of status on public.attendees");
    expect(sql).toContain("when (new.status = 'approved' and old.status is distinct from 'approved')");
    expect(body("set_registration_terms_approved_at")).toContain("set approved_at = pg_catalog.now() where attendee_id = new.id");
  });

  it("odwołanie: zatwierdzony po terminie bez opłaty; dane do faktury zostają tylko przy opłacie", () => {
    const b = body("cancel_attendee_registration");
    expect(b).toContain(
      "and v_terms.approved_at is not null and (v_terms.approved_at <= v_terms.accepted_at or v_event.starts_at is null or v_terms.approved_at < v_event.starts_at) and (v_terms.approved_at <= v_terms.free_cancel_until or v_terms.accepted_at > v_terms.free_cancel_until);",
    );
    expect(b).toContain("invoice_data = case when v_late then invoice_data end");
  });

  it("ponowne zatwierdzenie czyści cancelled_at", () => {
    expect(sql).toContain("before update of status on public.attendees");
    expect(sql).toContain("when (new.status in ('pending', 'approved') and new.cancelled_at is not null)");
  });

  it("zapis: uczestnik i warunki razem, konflikt adresu nie jest przechwytywany", () => {
    const b = body("register_attendee_with_terms");
    expect(b.indexOf("insert into public.attendee_registration_terms")).toBeGreaterThan(b.indexOf("insert into public.attendees "));
    expect(b).not.toContain("exception when");
  });

  it("odwołanie: blokada wiersza, kolejność sprawdzeń przed zapisem", () => {
    const b = body("cancel_attendee_registration");
    const order = [
      b.indexOf("for update;"),
      b.indexOf("'already_cancelled'"),
      b.indexOf("'checked_in'"),
      b.indexOf("'ended'"),
      b.indexOf("'not_allowed'"),
      b.indexOf("update public.attendees set status = 'rejected'"),
    ];
    for (const i of order) expect(i).toBeGreaterThan(-1);
    expect([...order].sort((x, y) => x - y)).toEqual(order);
    expect(b).toContain("pg_catalog.now() > v_terms.free_cancel_until");
    // Zgłoszenie czekające na zatwierdzenie nigdy nie daje opłaty za odwołanie po terminie.
    expect(b).toContain("v_late := v_att.status = 'approved' and v_terms.fee_net is not null");
  });

  it("wszystkie odwołania do tabel z nazwą schematu", () => {
    for (const f of FUNCTIONS) {
      for (const m of body(f).matchAll(/\b(?:from|insert into|(?<!for )update|join)\s+([a-z_.]+)/g)) {
        expect(m[1], m[0]).toMatch(/^public\./);
      }
    }
  });

  it("CHECK kolejki maili: nowy rodzaj, zachowane dotychczasowe", () => {
    expect(sql).toContain("if pg_catalog.to_regclass('public.email_outbox') is not null then");
    expect(sql).toContain(
      "check (kind in ('attendee_confirmation', 'attendee_pending', 'attendee_rejected', 'order_invoice_request', 'attendee_cancelled'))",
    );
  });
});
