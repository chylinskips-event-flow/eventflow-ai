import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

// Statyczna kontrola migracji 20261231150000_invoice_requests.sql: idempotentna, krótki lock_timeout,
// bez nowych funkcji i bez zmian danych, nowy rodzaj maila w CHECK kolejki (tylko gdy tabela istnieje).

const sql = readFileSync(join(process.cwd(), "supabase", "migrations", "20261231150000_invoice_requests.sql"), "utf8")
  .replace(/--[^\n]*/g, "")
  .replace(/\s+/g, " ")
  .toLowerCase()
  .trim();

describe("migracja: prośby o fakturę", () => {
  it("lock_timeout na początku, zdjęty przed odświeżeniem schematu PostgREST", () => {
    expect(sql.startsWith("set lock_timeout = '5s';")).toBe(true);
    expect(sql.endsWith("reset lock_timeout; notify pgrst, 'reload schema';")).toBe(true);
  });

  it("kolumny oznaczenia faktury i indeks — idempotentnie", () => {
    expect(sql).toContain("alter table public.orders add column if not exists invoice_issued_at timestamptz;");
    expect(sql).toContain(
      "add column if not exists invoice_issued_by uuid references auth.users (id) on delete set null;",
    );
    expect(sql).toMatch(/create index if not exists orders_event_invoice_idx on public\.orders \(event_id, created_at desc\) where invoice_data is not null;/);
  });

  it("CHECK kolejki maili z nowym rodzajem, zachowane dotychczasowe; pominięte bez tabeli", () => {
    expect(sql).toContain("if pg_catalog.to_regclass('public.email_outbox') is not null then");
    expect(sql).toContain("drop constraint if exists email_outbox_kind_check");
    expect(sql).toContain(
      "check (kind in ('attendee_confirmation', 'attendee_pending', 'attendee_rejected', 'order_invoice_request'))",
    );
  });

  it("bez nowych funkcji, uprawnień i zmian danych", () => {
    expect(sql).not.toMatch(/create (or replace )?function/);
    expect(sql).not.toMatch(/\b(grant|revoke|insert|truncate)\b/);
    expect(sql).not.toMatch(/(?<!on )\bdelete\b/);
    expect(sql).not.toMatch(/\bupdate public\./);
  });
});
