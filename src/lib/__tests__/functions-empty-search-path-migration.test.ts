import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

// Statyczna kontrola migracji 20261231130000_functions_empty_search_path.sql (pusty search_path
// we wszystkich dotychczasowych funkcjach public) i strażnik dla kolejnych migracji: każda nowa
// funkcja ma mieć SET search_path = ''. Zachowanie funkcji z pustą ścieżką sprawdzono na
// Postgresie (plpgsql_check + ponowne utworzenie funkcji SQL); tu pilnujemy kontraktu.

const DIR = join(process.cwd(), "supabase", "migrations");
const FILE = "20261231130000_functions_empty_search_path.sql";
const norm = (s: string) =>
  s.replace(/--[^\n]*/g, "").replace(/\s+/g, " ").toLowerCase().trim();
const sql = norm(readFileSync(join(DIR, FILE), "utf8"));

// Funkcje, które przed tą migracją nie miały pustego search_path (stan po wszystkich migracjach).
const EXPECTED = [
  "public.claim_email_outbox(uuid,integer)",
  "public.confirm_paid_order(uuid,text)",
  "public.consume_usage(uuid,text,integer)",
  "public.create_pending_order_with_discount(uuid,uuid,text,text,text,boolean,integer,text)",
  "public.current_user_org_role()",
  "public.delete_attendee_releasing_tickets(uuid)",
  "public.disable_discount_codes_of_deleted_ticket_type()",
  "public.enforce_attendee_plan_limit()",
  "public.enforce_event_plan_limits()",
  "public.enforce_question_limit()",
  "public.enforce_single_organization()",
  "public.event_route_status(text)",
  "public.event_slug_for_domain(text)",
  "public.get_ticket_types_with_availability(uuid)",
  "public.has_event_access(uuid,text)",
  "public.has_event_row_access(uuid,uuid,text)",
  "public.has_org_access(uuid,text)",
  "public.has_org_wide_access(uuid)",
  "public.is_current_user_suspended()",
  "public.is_event_suspended(text)",
  "public.is_event_suspended_by_id(uuid)",
  "public.is_platform_admin()",
  "public.mark_order_overbooked(uuid,text)",
  "public.org_entitlement_sources(uuid)",
  "public.org_plan_feature(uuid,text)",
  "public.org_plan_limit(uuid,text)",
  "public.partner_lead_audit_append_only()",
  "public.plan_limits_enforced()",
  "public.platform_event_counts(uuid[])",
  "public.platform_org_event_counts()",
  "public.poll_option_counts(uuid[])",
  "public.questions_sync_vote_count()",
  "public.release_deleted_attendee_tickets(uuid,uuid)",
  "public.release_discount_code_use(uuid)",
  "public.release_rejected_attendee_tickets(uuid,uuid)",
  "public.session_engagement_summary(uuid)",
  "public.set_updated_at()",
  "public.try_consume_rate_limit(text,text[],integer[],integer)",
  "public.try_record_access_link_request(uuid,text,text,timestamp with time zone,integer,integer)",
  "public.try_reserve_ticket_quantity(uuid,integer)",
  "public.try_use_discount_code(uuid)",
  "public.unreserve_ticket_quantity(uuid,integer)",
];

describe("migracja: pusty search_path w funkcjach public", () => {
  it("lock_timeout na początku, zdjęty przed odświeżeniem schematu PostgREST na końcu", () => {
    expect(sql.startsWith("set lock_timeout = '5s';")).toBe(true);
    expect(sql.endsWith("reset lock_timeout; notify pgrst, 'reload schema';")).toBe(true);
  });

  it("obejmuje dokładnie 42 funkcji, każdą raz", () => {
    const listed = [...sql.matchAll(/'(public\.[a-z_]+\([^']*\))'/g)].map((m) => m[1]);
    expect(listed).toEqual(EXPECTED.map((s) => s.toLowerCase()));
    expect(new Set(listed).size).toBe(listed.length);
  });

  it("brakująca funkcja jest pomijana (to_regprocedure), a nie przerywa migracji", () => {
    expect(sql).toContain("v_fn := pg_catalog.to_regprocedure(v_sig);");
    expect(sql).toContain("if v_fn is null then");
    expect(sql).toContain("alter function %s set search_path = %l");
  });

  it("nie zmienia treści funkcji, uprawnień ani danych", () => {
    expect(sql).not.toMatch(/create (or replace )?function/);
    expect(sql).not.toMatch(/\b(grant|revoke|drop|insert|delete|truncate)\b/);
    expect(sql).not.toMatch(/\bupdate public\./);
  });
});

describe("strażnik: nowe funkcje mają pusty search_path", () => {
  const later = readdirSync(DIR)
    .filter((f) => f.endsWith(".sql") && f > FILE)
    .sort();

  it.each(later.length ? later : ["(brak nowszych migracji)"])("%s", (file) => {
    if (!file.endsWith(".sql")) return;
    const text = norm(readFileSync(join(DIR, file), "utf8"));
    const blocks = text.split(/(?=create (?:or replace )?function )/).slice(1);
    for (const block of blocks) {
      const header = block.slice(0, block.search(/ as \$/) === -1 ? 400 : block.search(/ as \$/));
      expect(header, block.slice(0, 120)).toContain("set search_path = ''");
    }
  });
});
