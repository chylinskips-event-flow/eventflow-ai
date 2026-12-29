-- Opłata za nieobecność i dane do faktury przy zapisie na bezpłatne wydarzenie. Udział jest
-- bezpłatny, ale osoba, która nie odwoła rezerwacji w terminie i nie przyjdzie, może zostać
-- obciążona opłatą. Eventro NIE pobiera opłaty i NIE wystawia faktur: zapisuje zaakceptowane
-- warunki i dane nabywcy, a organizator po wydarzeniu dostaje listę osób do obciążenia.
--
-- 1. events: no_show_fee_net (grosze netto, NULL = bez opłaty), free_cancel_days (do ilu dni przed
--    wydarzeniem odwołanie jest bezpłatne), registration_invoice (off | optional | required).
--    Wartości domyślne = wydarzenia działają jak dotąd.
-- 2. attendees.cancelled_at — uczestnik sam odwołał rezerwację. Status to wtedy 'rejected' (zwalnia
--    adres w attendees_event_email_active_key i miejsce w limicie planu, bilet przestaje działać);
--    cancelled_at odróżnia odwołanie od odrzucenia przez organizatora. Powrót do 'pending'/'approved'
--    dowolną drogą czyści cancelled_at (wyzwalacz).
-- 3. attendee_registration_terms — co osoba zaakceptowała przy zapisie (kwota, termin, dokładna treść)
--    i dane do faktury. Osobna tabela, bo attendees jest czytane w całości w wielu miejscach.
--    Tylko service_role (RLS bez polityk, REVOKE dla anon i authenticated).
--    approved_at — chwila ostatniego zatwierdzenia (wyzwalacz na attendees.status). Osoba, która
--    zapisała się przed terminem, a organizator zatwierdził ją po terminie, nie płaci opłaty.
-- 4. register_attendee_with_terms(...) — uczestnik i warunki w jednej transakcji. Zajęty adres kończy
--    się błędem 23505 jak przy zwykłym zapisie.
-- 5. cancel_attendee_registration(...) — odwołanie rezerwacji pod blokadą wiersza; ponowne wywołanie
--    zwraca already_cancelled. Odwołanie bez opłaty usuwa dane do faktury (nie są już potrzebne). Wynik: jsonb {result, late}; result: cancelled | already_cancelled |
--    checked_in | ended | not_allowed | not_found. not_allowed = osoba bez zaakceptowanych warunków,
--    której miejsce pochodzi z biletu, importu albo od partnera.
-- 6. email_outbox.kind: nowy rodzaj 'attendee_cancelled' (potwierdzenie odwołania).
--
-- Idempotentna. Aplikacja działa bez tej migracji: brak kolumn = funkcja wyłączona.

SET lock_timeout = '5s';

-- ── 1. Ustawienia wydarzenia ───────────────────────────────────────────────
ALTER TABLE public.events
  ADD COLUMN IF NOT EXISTS no_show_fee_net integer
  CONSTRAINT events_no_show_fee_net_check CHECK (no_show_fee_net >= 100 AND no_show_fee_net <= 1000000);
ALTER TABLE public.events
  ADD COLUMN IF NOT EXISTS free_cancel_days integer NOT NULL DEFAULT 3
  CONSTRAINT events_free_cancel_days_check CHECK (free_cancel_days >= 1 AND free_cancel_days <= 60);
ALTER TABLE public.events
  ADD COLUMN IF NOT EXISTS registration_invoice text NOT NULL DEFAULT 'off'
  CONSTRAINT events_registration_invoice_check CHECK (registration_invoice IN ('off', 'optional', 'required'));

-- ── 2. Odwołanie przez uczestnika ──────────────────────────────────────────
ALTER TABLE public.attendees ADD COLUMN IF NOT EXISTS cancelled_at timestamptz;

CREATE OR REPLACE FUNCTION public.clear_attendee_cancelled_at()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  NEW.cancelled_at := NULL;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS clear_attendee_cancelled_at ON public.attendees;
CREATE TRIGGER clear_attendee_cancelled_at
  BEFORE UPDATE OF status ON public.attendees
  FOR EACH ROW
  WHEN (NEW.status IN ('pending', 'approved') AND NEW.cancelled_at IS NOT NULL)
  EXECUTE FUNCTION public.clear_attendee_cancelled_at();

-- ── 3. Zaakceptowane warunki i dane do faktury ─────────────────────────────
CREATE TABLE IF NOT EXISTS public.attendee_registration_terms (
  attendee_id       uuid        PRIMARY KEY REFERENCES public.attendees (id) ON DELETE CASCADE,
  event_id          uuid        NOT NULL REFERENCES public.events (id) ON DELETE CASCADE,
  fee_net           integer,
  currency          text        NOT NULL DEFAULT 'PLN',
  free_cancel_until timestamptz,
  terms_text        text,
  accepted_at       timestamptz,
  approved_at       timestamptz,
  invoice_data      jsonb,
  late_cancel       boolean     NOT NULL DEFAULT false,
  fee_waived_at     timestamptz,
  fee_invoiced_at   timestamptz,
  created_at        timestamptz NOT NULL DEFAULT now(),
  -- Opłata tylko z zapisaną akceptacją i treścią warunków.
  CONSTRAINT attendee_registration_terms_accepted_check
    CHECK (fee_net IS NULL OR (fee_net > 0 AND accepted_at IS NOT NULL AND terms_text IS NOT NULL AND terms_text <> ''))
);
CREATE INDEX IF NOT EXISTS attendee_registration_terms_event_idx
  ON public.attendee_registration_terms (event_id);
ALTER TABLE public.attendee_registration_terms ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.attendee_registration_terms FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.attendee_registration_terms TO service_role;

-- SECURITY DEFINER: organizator zatwierdza zgłoszenie własną sesją, a ta tabela jest tylko dla service_role.
CREATE OR REPLACE FUNCTION public.set_registration_terms_approved_at()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  UPDATE public.attendee_registration_terms
     SET approved_at = pg_catalog.now()
   WHERE attendee_id = NEW.id;
  RETURN NULL;
END;
$$;

DROP TRIGGER IF EXISTS set_registration_terms_approved_at ON public.attendees;
CREATE TRIGGER set_registration_terms_approved_at
  AFTER UPDATE OF status ON public.attendees
  FOR EACH ROW
  WHEN (NEW.status = 'approved' AND OLD.status IS DISTINCT FROM 'approved')
  EXECUTE FUNCTION public.set_registration_terms_approved_at();

-- ── 4. Zapis uczestnika razem z warunkami ──────────────────────────────────
CREATE OR REPLACE FUNCTION public.register_attendee_with_terms(
  p_event_id          uuid,
  p_first_name        text,
  p_last_name         text,
  p_email             text,
  p_company           text,
  p_job_title         text,
  p_industry          text,
  p_interests         text[],
  p_goal              text,
  p_marketing_consent boolean,
  p_status            text,
  p_fee_net           integer,
  p_currency          text,
  p_free_cancel_until timestamptz,
  p_terms_text        text,
  p_invoice_data      jsonb
) RETURNS jsonb
LANGUAGE plpgsql
SET search_path = ''
AS $$
DECLARE
  v_id       uuid;
  v_qr       text;
  v_check_in text;
BEGIN
  IF p_status IS NULL OR p_status NOT IN ('pending', 'approved') THEN
    RAISE EXCEPTION 'invalid status' USING ERRCODE = '22023';
  END IF;

  -- Konflikt aktywnego adresu (23505) celowo bez obsługi: aplikacja rozpoznaje go po nazwie indeksu.
  INSERT INTO public.attendees (event_id, first_name, last_name, email, company, job_title, industry,
                                interests, goal, gdpr_consent_at, marketing_consent, status)
  VALUES (p_event_id, p_first_name, p_last_name, p_email, p_company, p_job_title, p_industry,
          p_interests, p_goal, pg_catalog.now(), COALESCE(p_marketing_consent, false), p_status)
  RETURNING id, qr_code_token, check_in_token INTO v_id, v_qr, v_check_in;

  INSERT INTO public.attendee_registration_terms (attendee_id, event_id, fee_net, currency,
                                                  free_cancel_until, terms_text, accepted_at, approved_at,
                                                  invoice_data)
  VALUES (v_id, p_event_id, p_fee_net, COALESCE(p_currency, 'PLN'),
          CASE WHEN p_fee_net IS NOT NULL THEN p_free_cancel_until END,
          CASE WHEN p_fee_net IS NOT NULL THEN p_terms_text END,
          CASE WHEN p_fee_net IS NOT NULL THEN pg_catalog.now() END,
          CASE WHEN p_status = 'approved' THEN pg_catalog.now() END,
          p_invoice_data);

  RETURN pg_catalog.jsonb_build_object('id', v_id, 'qr_code_token', v_qr, 'check_in_token', v_check_in);
END;
$$;

-- ── 5. Odwołanie rezerwacji ────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.cancel_attendee_registration(
  p_attendee_id uuid,
  p_event_id    uuid
) RETURNS jsonb
LANGUAGE plpgsql
SET search_path = ''
AS $$
DECLARE
  v_att       record;
  v_event     record;
  v_terms     record;
  v_has_terms boolean;
  v_late      boolean := false;
BEGIN
  -- Blokada wiersza: podwójne kliknięcie i zameldowanie na recepcji idą po kolei.
  SELECT a.status, a.cancelled_at, a.checked_in_at, a.imported_at, a.partner_id
    INTO v_att
    FROM public.attendees a
   WHERE a.id = p_attendee_id
     AND a.event_id = p_event_id
   FOR UPDATE;
  IF NOT FOUND THEN
    RETURN pg_catalog.jsonb_build_object('result', 'not_found', 'late', false);
  END IF;

  SELECT t.fee_net, t.free_cancel_until, t.late_cancel, t.accepted_at, t.approved_at
    INTO v_terms
    FROM public.attendee_registration_terms t
   WHERE t.attendee_id = p_attendee_id
     AND t.event_id = p_event_id;
  v_has_terms := FOUND;

  IF v_att.status NOT IN ('pending', 'approved') THEN
    IF v_att.cancelled_at IS NOT NULL THEN
      RETURN pg_catalog.jsonb_build_object('result', 'already_cancelled',
                                           'late', v_has_terms AND COALESCE(v_terms.late_cancel, false));
    END IF;
    RETURN pg_catalog.jsonb_build_object('result', 'not_found', 'late', false);
  END IF;

  IF v_att.checked_in_at IS NOT NULL THEN
    RETURN pg_catalog.jsonb_build_object('result', 'checked_in', 'late', false);
  END IF;

  -- Liczy się godzina zakończenia, nie status (eventHasEnded w no-show-core.ts).
  SELECT COALESCE(e.ends_at, e.starts_at) AS ends_at, e.starts_at
    INTO v_event
    FROM public.events e
   WHERE e.id = p_event_id
     AND e.deleted_at IS NULL;
  IF NOT FOUND THEN
    RETURN pg_catalog.jsonb_build_object('result', 'not_found', 'late', false);
  END IF;
  IF v_event.ends_at <= pg_catalog.now() THEN
    RETURN pg_catalog.jsonb_build_object('result', 'ended', 'late', false);
  END IF;

  -- Miejsce z biletu, importu albo od partnera (bez warunków z formularza): tą drogą nie odwołujemy.
  IF NOT v_has_terms AND (
    v_att.imported_at IS NOT NULL
    OR v_att.partner_id IS NOT NULL
    OR EXISTS (SELECT 1 FROM public.tickets k WHERE k.attendee_id = p_attendee_id)
  ) THEN
    RETURN pg_catalog.jsonb_build_object('result', 'not_allowed', 'late', false);
  END IF;

  -- Opłata po terminie dotyczy tylko zatwierdzonych: osoba, która czekała na decyzję, nie miała miejsca.
  -- Zapisana przed terminem, a zatwierdzona po nim, też nie płaci; podobnie zatwierdzona dopiero po
  -- rozpoczęciu wydarzenia (ten sam warunek: feeBinds w no-show-core.ts).
  IF v_has_terms THEN
    v_late := v_att.status = 'approved'
              AND v_terms.fee_net IS NOT NULL
              AND v_terms.free_cancel_until IS NOT NULL
              AND pg_catalog.now() > v_terms.free_cancel_until
              AND v_terms.approved_at IS NOT NULL
              AND (v_terms.approved_at <= v_terms.accepted_at OR v_event.starts_at IS NULL
                   OR v_terms.approved_at < v_event.starts_at)
              AND (v_terms.approved_at <= v_terms.free_cancel_until OR v_terms.accepted_at > v_terms.free_cancel_until);
    UPDATE public.attendee_registration_terms
       SET late_cancel = v_late,
           invoice_data = CASE WHEN v_late THEN invoice_data END
     WHERE attendee_id = p_attendee_id
       AND event_id = p_event_id;
  END IF;

  UPDATE public.attendees
     SET status = 'rejected',
         cancelled_at = pg_catalog.now()
   WHERE id = p_attendee_id
     AND event_id = p_event_id;

  RETURN pg_catalog.jsonb_build_object('result', 'cancelled', 'late', v_late);
END;
$$;

-- ── 6. Nowy rodzaj maila w kolejce ─────────────────────────────────────────
DO $$
BEGIN
  IF pg_catalog.to_regclass('public.email_outbox') IS NOT NULL THEN
    ALTER TABLE public.email_outbox DROP CONSTRAINT IF EXISTS email_outbox_kind_check;
    ALTER TABLE public.email_outbox ADD CONSTRAINT email_outbox_kind_check
      CHECK (kind IN ('attendee_confirmation', 'attendee_pending', 'attendee_rejected', 'order_invoice_request',
                      'attendee_cancelled'));
  END IF;
END;
$$;

-- ── 7. Uprawnienia ─────────────────────────────────────────────────────────
REVOKE ALL ON FUNCTION public.clear_attendee_cancelled_at() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.set_registration_terms_approved_at() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.register_attendee_with_terms(uuid, text, text, text, text, text, text, text[], text, boolean, text, integer, text, timestamptz, text, jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.register_attendee_with_terms(uuid, text, text, text, text, text, text, text[], text, boolean, text, integer, text, timestamptz, text, jsonb) TO service_role;
REVOKE ALL ON FUNCTION public.cancel_attendee_registration(uuid, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.cancel_attendee_registration(uuid, uuid) TO service_role;

RESET lock_timeout;
NOTIFY pgrst, 'reload schema';
