-- Pusty search_path we wszystkich pozostałych funkcjach schematu public (42 funkcji).
--
-- Dotąd 20 funkcji SECURITY DEFINER (uprawnienia, limity planu, trasy wydarzeń, liczniki) miało
-- search_path = public (część z pg_temp), a 22 funkcje SECURITY INVOKER — public albo żadnego
-- (ścieżka wywołującego). Funkcja z uprawnieniami właściciela i ścieżką obejmującą schemat,
-- w którym ktoś inny może tworzyć obiekty, może wywołać cudzy obiekt zamiast naszego. Pusty
-- search_path to zamyka — jak w nowszych funkcjach (np. 20261231110000, 20261231120000).
--
-- Treść funkcji się nie zmienia: wszystkie odwołania do tabel, typów i innych funkcji mają już
-- nazwę schematu (public.*, auth.uid()), a reszta to wbudowane obiekty pg_catalog. Sprawdzone
-- na lokalnej bazie po wszystkich migracjach: plpgsql_check dla funkcji PL/pgSQL i ponowne
-- utworzenie funkcji SQL z pustą ścieżką — bez błędów; dynamicznego SQL w tych funkcjach nie ma.
-- Wyniki, uprawnienia (GRANT/REVOKE), wyzwalacze i polityki RLS bez zmian.
--
-- Idempotentna: ALTER FUNCTION … SET nadpisuje ustawienie przy każdym uruchomieniu. Funkcja,
-- której w bazie nie ma (np. inna historia migracji), jest pomijana i wypisana w NOTICE —
-- migracja nie przerywa się w połowie.

SET lock_timeout = '5s';

DO $$
DECLARE
  v_sig     text;
  v_fn      regprocedure;
  v_done    int := 0;
  v_missing text[] := ARRAY[]::text[];
BEGIN
  FOREACH v_sig IN ARRAY ARRAY[
    'public.claim_email_outbox(uuid,integer)',
    'public.confirm_paid_order(uuid,text)',
    'public.consume_usage(uuid,text,integer)',
    'public.create_pending_order_with_discount(uuid,uuid,text,text,text,boolean,integer,text)',
    'public.current_user_org_role()',
    'public.delete_attendee_releasing_tickets(uuid)',
    'public.disable_discount_codes_of_deleted_ticket_type()',
    'public.enforce_attendee_plan_limit()',
    'public.enforce_event_plan_limits()',
    'public.enforce_question_limit()',
    'public.enforce_single_organization()',
    'public.event_route_status(text)',
    'public.event_slug_for_domain(text)',
    'public.get_ticket_types_with_availability(uuid)',
    'public.has_event_access(uuid,text)',
    'public.has_event_row_access(uuid,uuid,text)',
    'public.has_org_access(uuid,text)',
    'public.has_org_wide_access(uuid)',
    'public.is_current_user_suspended()',
    'public.is_event_suspended(text)',
    'public.is_event_suspended_by_id(uuid)',
    'public.is_platform_admin()',
    'public.mark_order_overbooked(uuid,text)',
    'public.org_entitlement_sources(uuid)',
    'public.org_plan_feature(uuid,text)',
    'public.org_plan_limit(uuid,text)',
    'public.partner_lead_audit_append_only()',
    'public.plan_limits_enforced()',
    'public.platform_event_counts(uuid[])',
    'public.platform_org_event_counts()',
    'public.poll_option_counts(uuid[])',
    'public.questions_sync_vote_count()',
    'public.release_deleted_attendee_tickets(uuid,uuid)',
    'public.release_discount_code_use(uuid)',
    'public.release_rejected_attendee_tickets(uuid,uuid)',
    'public.session_engagement_summary(uuid)',
    'public.set_updated_at()',
    'public.try_consume_rate_limit(text,text[],integer[],integer)',
    'public.try_record_access_link_request(uuid,text,text,timestamp with time zone,integer,integer)',
    'public.try_reserve_ticket_quantity(uuid,integer)',
    'public.try_use_discount_code(uuid)',
    'public.unreserve_ticket_quantity(uuid,integer)'
  ] LOOP
    v_fn := pg_catalog.to_regprocedure(v_sig);
    IF v_fn IS NULL THEN
      v_missing := v_missing || v_sig;
      CONTINUE;
    END IF;
    EXECUTE pg_catalog.format('ALTER FUNCTION %s SET search_path = %L', v_fn, '');
    v_done := v_done + 1;
  END LOOP;
  RAISE NOTICE 'search_path = '''': % funkcji, pominięte (brak w bazie): %',
    v_done, CASE WHEN pg_catalog.cardinality(v_missing) = 0 THEN 'brak' ELSE pg_catalog.array_to_string(v_missing, ', ') END;
END;
$$;

RESET lock_timeout;

NOTIFY pgrst, 'reload schema';
