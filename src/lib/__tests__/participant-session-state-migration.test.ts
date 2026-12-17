import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

// Statyczna kontrola migracji 20261230100000_participant_session_state.sql („moje” dane uczestnika na
// stronie sesji jednym wywołaniem). Zachowanie SQL sprawdza się na Postgresie; tu pilnujemy kontraktu
// z readMySessionState (src/lib/engagement.ts), uprawnień i idempotentności.

const sql = readFileSync(
  join(process.cwd(), "supabase", "migrations", "20261230100000_participant_session_state.sql"),
  "utf8",
)
  .replace(/--[^\n]*/g, "")
  .replace(/\s+/g, " ")
  .toLowerCase();

const SIGNATURE = "public.participant_session_state(uuid, uuid, uuid)";

describe("migracja: participant_session_state", () => {
  it("lock_timeout ustawiany na początku i zdejmowany", () => {
    expect(sql.trim().startsWith("set lock_timeout = '5s';")).toBe(true);
    expect(sql).toContain("reset lock_timeout;");
  });

  it("idempotentna: create or replace, bez drop i bez zmian w tabelach", () => {
    expect(sql).toContain(
      "create or replace function public.participant_session_state( p_session_id uuid, p_attendee_id uuid, p_poll_id uuid default null )",
    );
    expect(sql).not.toMatch(/\bdrop\b/);
    expect(sql).not.toMatch(/\b(alter|insert|update|delete)\b/);
  });

  it("security definer ze stałym search_path, tylko do odczytu", () => {
    expect(sql).toContain("returns json language sql stable security definer set search_path = ''");
  });

  it("tylko service_role: odebrane public, anon i authenticated", () => {
    expect(sql).toContain(`revoke all on function ${SIGNATURE} from public, anon, authenticated;`);
    expect(sql).toContain(`grant execute on function ${SIGNATURE} to service_role;`);
    expect(sql).not.toMatch(/grant [^;]* to (anon|authenticated|public)/);
  });

  it("zwraca klucze czytane przez readMySessionState", () => {
    for (const key of ["'voted_question_ids'", "'poll_option_id'", "'feedback'", "'rating'", "'comment'"]) {
      expect(sql).toContain(key);
    }
    // Pusta lista głosów to [] (nie null).
    expect(sql).toContain("'[]'::json");
  });

  it("każdy odczyt zawężony do uczestnika i sesji; odpowiedź tylko dla ankiety tej sesji", () => {
    expect(sql).toContain("where v.attendee_id = p_attendee_id and q.session_id = p_session_id");
    expect(sql).toContain(
      "where p_poll_id is not null and a.poll_id = p_poll_id and a.attendee_id = p_attendee_id and p.session_id = p_session_id",
    );
    expect(sql).toContain("where f.session_id = p_session_id and f.attendee_id = p_attendee_id");
  });

  it("odświeża schemat PostgREST", () => {
    expect(sql).toContain("notify pgrst, 'reload schema';");
  });
});
