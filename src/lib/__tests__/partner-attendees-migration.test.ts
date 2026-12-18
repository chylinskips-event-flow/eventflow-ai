import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

// Statyczna kontrola migracji 20261231140000_partner_attendees.sql (bilety partnera: limit osób
// partnera, attendees.partner_id, atomowe add_partner_attendee). Zachowanie SQL sprawdza
// e2e/tests/45-partner-attendees.spec.ts na lokalnym Supabase; tu kontrakt, idempotentność i uprawnienia.

const raw = readFileSync(join(process.cwd(), "supabase", "migrations", "20261231140000_partner_attendees.sql"), "utf8");
const sql = raw
  .replace(/--[^\n]*/g, "")
  .replace(/\s+/g, " ")
  .toLowerCase()
  .trim();

function body(name: string): string {
  const m = sql.match(new RegExp(`create or replace function public\\.${name}\\(.*?\\$\\$(.*?)\\$\\$;`));
  if (!m) throw new Error(`brak funkcji ${name}`);
  return m[1];
}

function header(name: string): string {
  const m = sql.match(new RegExp(`create or replace function public\\.${name}\\((.*?)\\$\\$`));
  if (!m) throw new Error(`brak funkcji ${name}`);
  return m[1];
}

describe("migracja: bilety partnera", () => {
  it("lock_timeout na początku, RESET i przeładowanie schematu PostgREST na końcu", () => {
    expect(sql.startsWith("set lock_timeout = '5s';")).toBe(true);
    expect(sql.endsWith("reset lock_timeout; notify pgrst, 'reload schema';")).toBe(true);
  });

  it("idempotentna: IF NOT EXISTS, CREATE OR REPLACE, bez DROP", () => {
    expect(sql).toContain(
      "alter table public.partners add column if not exists attendee_quota integer not null default 0 constraint partners_attendee_quota_check check (attendee_quota >= 0 and attendee_quota <= 1000);",
    );
    expect(sql).toContain(
      "alter table public.attendees add column if not exists partner_id uuid references public.partners(id) on delete set null;",
    );
    expect(sql).toContain(
      "create index if not exists attendees_partner_id_idx on public.attendees (partner_id) where partner_id is not null;",
    );
    expect(sql).not.toMatch(/create function /);
    expect(sql).not.toMatch(/\bdrop\b/);
  });

  it("add_partner_attendee: pusty search_path, tylko service_role", () => {
    expect(header("add_partner_attendee")).toContain("set search_path = ''");
    expect(header("add_partner_attendee")).not.toContain("security definer");
    const sig = "public.add_partner_attendee(uuid, uuid, text, text, text, integer)";
    expect(sql).toContain(`revoke all on function ${sig} from public, anon, authenticated;`);
    expect(sql).toContain(`grant execute on function ${sig} to service_role;`);
  });

  it("limit partnera atomowo: blokada wiersza partnera przed liczeniem i wstawieniem", () => {
    const b = body("add_partner_attendee");
    const lock = b.indexOf("for update;");
    expect(lock).toBeGreaterThan(-1);
    expect(b.indexOf("from public.partners p where p.id = p_partner_id and p.event_id = p_event_id")).toBeLessThan(lock);
    expect(b.indexOf("insert into public.attendees")).toBeGreaterThan(lock);
    // Liczą się aktywne osoby partnera; usunięte (brak wiersza) i odrzucone zwalniają miejsce.
    expect(b).toContain("where a.partner_id = p_partner_id and a.status in ('pending', 'approved');");
    expect(b).toContain("if v_used >= v_quota then");
  });

  it("limit planu pod tą samą blokadą doradczą co wyzwalacz enforce_attendee_plan_limit", () => {
    const b = body("add_partner_attendee");
    expect(b).toContain("pg_catalog.hashtextextended('plan_max_attendees:' || p_event_id::text, 0)");
    expect(b).toContain("a.status <> 'rejected'");
    expect(b).toContain("if v_count >= p_plan_limit then");
  });

  it("duplikat adresu: ten sam partner → already_yours, inny zapis → unavailable (neutralnie)", () => {
    const b = body("add_partner_attendee");
    expect(b).toContain("pg_catalog.lower(pg_catalog.btrim(a.email)) = v_email");
    expect(b).toContain("and a.partner_id = p_partner_id and pg_catalog.lower(pg_catalog.btrim(a.email)) = v_email");
    expect(b).toContain("'result', 'already_yours'");
    expect(b).toContain("'result', 'unavailable'");
    expect(b).toContain("exception when unique_violation then");
  });

  it("kolejność bez wyroczni zapisów: already_yours → quota → plan_limit → unavailable → insert", () => {
    const b = body("add_partner_attendee");
    const order = [
      b.indexOf("'result', 'already_yours'"),
      b.indexOf("if v_used >= v_quota then"),
      b.indexOf("if v_count >= p_plan_limit then"),
      b.indexOf("'result', 'unavailable'"),
      b.indexOf("insert into public.attendees"),
    ];
    for (const i of order) expect(i).toBeGreaterThan(-1);
    expect([...order].sort((x, y) => x - y)).toEqual(order);
    // Sprawdzenie adresu w całym wydarzeniu (bez warunku partner_id) dopiero po limitach.
    const globalCheck = b.indexOf(
      "where a.event_id = p_event_id and pg_catalog.lower(pg_catalog.btrim(a.email)) = v_email and a.status in ('pending', 'approved') ) then",
    );
    expect(globalCheck).toBeGreaterThan(b.indexOf("if v_count >= p_plan_limit then"));
  });

  it("osoba partnera: zatwierdzona, bez networkingu, bez zamówień i biletów sprzedaży", () => {
    const b = body("add_partner_attendee");
    expect(b).toContain(
      "insert into public.attendees (event_id, partner_id, first_name, last_name, email, status, networking_visible)",
    );
    expect(b).toContain("'approved', false)");
    expect(b).not.toMatch(/\b(orders|order_items|tickets|ticket_types|quantity_sold)\b/);
  });

  it("wszystkie odwołania do tabel z nazwą schematu", () => {
    const b = body("add_partner_attendee");
    for (const m of b.matchAll(/\b(?:(?<!distinct )from|insert into|update|join)\s+([a-z_.]+)/g)) {
      expect(m[1], m[0]).toMatch(/^public\./);
    }
  });
});
