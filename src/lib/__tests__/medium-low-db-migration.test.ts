import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

// Statyczna kontrola migracji 20261229100000_medium_low_db.sql (wyzwalacz updated_at na pytaniach,
// fillfactor, zbędne indeksy, indeks pod gallery_usage). Zachowanie SQL sprawdza się na Postgresie;
// tu pilnujemy kontraktu i idempotentności.

const sql = readFileSync(
  join(process.cwd(), "supabase", "migrations", "20261229100000_medium_low_db.sql"),
  "utf8",
)
  .replace(/--[^\n]*/g, "")
  .replace(/\s+/g, " ")
  .toLowerCase();

describe("migracja: drobne poprawki bazy (pytania, indeksy, galeria)", () => {
  it("lock_timeout ustawiany na początku i zdejmowany na końcu", () => {
    expect(sql.trim().startsWith("set lock_timeout = '5s';")).toBe(true);
    expect(sql.trim().endsWith("reset lock_timeout;")).toBe(true);
  });

  it("set_updated_at na questions nie odpala się przy zmianie vote_count", () => {
    expect(sql).toContain("drop trigger if exists set_updated_at on public.questions;");
    const m = sql.match(
      /create trigger set_updated_at before update of ([a-z_, ]+) on public\.questions for each row execute function public\.set_updated_at\(\);/,
    );
    expect(m, "brak wyzwalacza z listą kolumn").not.toBeNull();
    const cols = m![1].split(",").map((c) => c.trim());
    expect(cols).toEqual(
      expect.arrayContaining(["content", "status", "is_anonymous", "target_speaker_id"]),
    );
    expect(cols).not.toContain("vote_count");
    expect(cols).not.toContain("updated_at");
  });

  it("fillfactor 80 na questions", () => {
    expect(sql).toContain("alter table public.questions set (fillfactor = 80);");
  });

  it("usuwa tylko zbędne indeksy, idempotentnie", () => {
    const dropped = [...sql.matchAll(/drop index if exists public\.([a-z_]+);/g)].map((x) => x[1]);
    expect(dropped.sort()).toEqual(
      [
        "idx_attendees_email",
        "idx_attendees_qr_code_token",
        "idx_poll_answers_poll_id",
        "idx_question_votes_question_id",
        "idx_questions_session_id",
      ].sort(),
    );
    // Indeksy kluczy obcych po attendee_id zostają (kaskada przy usuwaniu uczestnika).
    expect(sql).not.toMatch(/drop index[^;]*attendee_id/);
    expect(sql).not.toMatch(/drop index (?!if exists)/);
  });

  it("indeks pod gallery_usage obejmuje warunek i sumowane kolumny (index-only scan)", () => {
    expect(sql).toContain(
      "create index if not exists event_photos_usage_idx on public.event_photos (status, created_at) include (event_id, size_bytes, original_bytes) where status in ('ready', 'uploading');",
    );
  });

  it("bez zmian danych, funkcji i uprawnień", () => {
    expect(sql).not.toMatch(/\b(insert|delete from|update public|create or replace function|grant|revoke|concurrently)\b/);
  });
});
