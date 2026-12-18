import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

// Statyczna kontrola migracji 20261231100000_event_page_visits_retention.sql (indeks pod
// codzienne sprzątanie odsłon, uprawnienia tylko dla service_role). Zachowanie SQL sprawdza się
// na Postgresie; tu pilnujemy kontraktu i idempotentności.

const sql = readFileSync(
  join(process.cwd(), "supabase", "migrations", "20261231100000_event_page_visits_retention.sql"),
  "utf8",
)
  .replace(/--[^\n]*/g, "")
  .replace(/\s+/g, " ")
  .toLowerCase()
  .trim();

describe("migracja: retencja event_page_visits", () => {
  it("lock_timeout na początku, zdjęty przed odświeżeniem schematu PostgREST na końcu", () => {
    expect(sql.startsWith("set lock_timeout = '5s';")).toBe(true);
    expect(sql.endsWith("reset lock_timeout; notify pgrst, 'reload schema';")).toBe(true);
  });

  it("btree na created_at, idempotentnie", () => {
    expect(sql).toContain(
      "create index if not exists event_page_visits_created_idx on public.event_page_visits (created_at);",
    );
    expect(sql).not.toContain("using brin");
    expect(sql).not.toMatch(/create index (?!if not exists)/);
    expect(sql).not.toContain("concurrently");
  });

  it("dostęp tylko dla service_role (PostgREST z kluczem serwisowym działa dalej)", () => {
    expect(sql).toContain("revoke all on table public.event_page_visits from public, anon, authenticated;");
    expect(sql).toContain("grant all on table public.event_page_visits to service_role;");
    expect(sql.indexOf("revoke all on table")).toBeLessThan(sql.indexOf("grant all on table"));
    expect(sql).not.toMatch(/grant [^;]* to [^;]*(anon|authenticated|public)/);
  });

  it("bez zmian danych i funkcji", () => {
    expect(sql).not.toMatch(/\b(delete|update|insert|truncate|drop|create (or replace )?function)\b/);
  });
});
