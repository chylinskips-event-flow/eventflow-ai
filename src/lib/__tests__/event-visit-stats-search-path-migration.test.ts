import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

// Statyczna kontrola migracji 20261231120000_event_visit_stats_search_path.sql: pusty search_path
// dla event_visit_stats (SECURITY DEFINER). Pusty search_path działa tylko, gdy treść funkcji
// odwołuje się do tabel z nazwą schematu — to też sprawdzamy na migracji, która ją definiuje.

const read = (name: string) =>
  readFileSync(join(process.cwd(), "supabase", "migrations", name), "utf8")
    .replace(/--[^\n]*/g, "")
    .replace(/\s+/g, " ")
    .toLowerCase()
    .trim();

const sql = read("20261231120000_event_visit_stats_search_path.sql");
const original = read("20261214100000_event_page_visits.sql");

describe("migracja: search_path event_visit_stats", () => {
  it("lock_timeout na początku, zdjęty przed odświeżeniem schematu PostgREST na końcu", () => {
    expect(sql.startsWith("set lock_timeout = '5s';")).toBe(true);
    expect(sql.endsWith("reset lock_timeout; notify pgrst, 'reload schema';")).toBe(true);
  });

  it("ustawia pusty search_path dla tej jednej sygnatury", () => {
    expect(sql).toContain(
      "alter function public.event_visit_stats(uuid, timestamptz, text) set search_path = '';",
    );
  });

  it("nie zmienia treści funkcji ani uprawnień", () => {
    expect(sql).not.toContain("create or replace");
    expect(sql).not.toMatch(/\b(grant|revoke|drop|insert|update|delete)\b/);
  });

  it("treść funkcji odwołuje się do tabel tylko z nazwą schematu", () => {
    const start = original.indexOf("create or replace function public.event_visit_stats");
    const body = original.slice(original.indexOf("as $$", start), original.indexOf("$$;", start));
    expect(body).toContain("from public.event_page_visits");
    // Każde FROM/JOIN wskazuje public.* albo CTE zdefiniowane w tej funkcji.
    const ctes = new Set(["v", "views", "regs", "first_touch", "regs_src"]);
    const refs = [...body.matchAll(/\b(?:from|join) ([a-z_][a-z0-9_.]*)/g)].map((m) => m[1]);
    expect(refs.length).toBeGreaterThan(0);
    for (const ref of refs) expect(ref.startsWith("public.") || ctes.has(ref)).toBe(true);
  });
});
