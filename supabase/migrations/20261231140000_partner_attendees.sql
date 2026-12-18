-- Bilety partnera: partner w swoim panelu dodaje osoby, dla których powstaje konto uczestnika
-- (wiersz attendees ze statusem 'approved' i check_in_token), żeby recepcja mogła je odhaczyć.
--
-- 1. partners.attendee_quota — ile osób może dodać partner; ustawia organizator (0 = nie może dodawać,
--    górna granica 1000 jak import gości).
-- 2. attendees.partner_id — od którego partnera jest osoba (ON DELETE SET NULL: po usunięciu partnera
--    osoby zostają jako zwykli uczestnicy) + indeks częściowy do listy osób partnera i limitu.
-- 3. add_partner_attendee(...) — atomowe dodanie osoby partnera:
--    - blokada wiersza partnera (FOR UPDATE): dwa równoległe dodania tego samego partnera nie przekroczą
--      limitu; liczą się aktywne osoby partnera (pending/approved), usunięte przez partnera
--      (status 'rejected') zwalniają miejsce;
--    - kolejność sprawdzeń (ważna — bez „wyroczni”, czy ktoś jest zapisany na wydarzenie):
--      1) 'already_yours' — adres aktywny na liście TEGO partnera (partner i tak go widzi);
--      2) 'quota' — limit partnera; 3) 'plan_limit' — limit planu;
--      4) dopiero na końcu 'unavailable' — adres zapisany inną drogą (aplikacja odpowiada neutralnie).
--      Przy pełnym limicie każdy nowy adres daje ten sam wynik, niezależnie od tego, czy jest zapisany;
--    - limit planu (max_attendees_per_event) przekazuje aplikacja (p_plan_limit, NULL = bez limitu):
--      service_role omija wyzwalacz enforce_attendee_plan_limit, więc liczymy tu pod tą samą blokadą
--      doradczą co wyzwalacz (plan_max_attendees:<event_id>);
--    - wstawienie: status 'approved', networking_visible = false (jak import gości), bez gdpr_consent_at,
--      bez imported_at (osoba nie trafia do kolejki biletów importu), bez zamówień i biletów sprzedaży
--      (pula biletów w sprzedaży bez zmian);
--    - konflikt na unikalnym indeksie adresu (równoległa rejestracja) → 'unavailable'.
--    Wynik: jsonb {result, attendee_id, used, quota}; result: added | already_yours | unavailable |
--    quota | plan_limit | not_found.
-- 4. Uprawnienia: funkcja tylko dla service_role (aplikacja woła ją z serwera po autoryzacji partnera).
--
-- Idempotentna. Aplikacja działa bez tej migracji: zakładka „Bilety partnera” informuje, że funkcja
-- jest jeszcze niedostępna, a reszta panelu działa jak dotąd.

SET lock_timeout = '5s';

-- ── 1. Limit osób partnera ─────────────────────────────────────────────────
ALTER TABLE public.partners
  ADD COLUMN IF NOT EXISTS attendee_quota integer NOT NULL DEFAULT 0
  CONSTRAINT partners_attendee_quota_check CHECK (attendee_quota >= 0 AND attendee_quota <= 1000);

-- ── 2. Powiązanie uczestnika z partnerem ───────────────────────────────────
ALTER TABLE public.attendees
  ADD COLUMN IF NOT EXISTS partner_id uuid REFERENCES public.partners(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS attendees_partner_id_idx
  ON public.attendees (partner_id)
  WHERE partner_id IS NOT NULL;

-- ── 3. Atomowe dodanie osoby partnera ──────────────────────────────────────
CREATE OR REPLACE FUNCTION public.add_partner_attendee(
  p_partner_id uuid,
  p_event_id   uuid,
  p_first_name text,
  p_last_name  text,
  p_email      text,
  p_plan_limit integer
) RETURNS jsonb
LANGUAGE plpgsql
SET search_path = ''
AS $$
DECLARE
  v_quota    integer;
  v_used     integer;
  v_email    text := pg_catalog.lower(pg_catalog.btrim(p_email));
  v_count    bigint;
  v_id       uuid;
BEGIN
  IF v_email IS NULL OR v_email = '' THEN
    RETURN pg_catalog.jsonb_build_object('result', 'not_found');
  END IF;

  -- Blokada wiersza partnera: dodania tego partnera idą po kolei (limit bez wyścigu).
  SELECT p.attendee_quota
    INTO v_quota
    FROM public.partners p
   WHERE p.id = p_partner_id
     AND p.event_id = p_event_id
   FOR UPDATE;
  IF NOT FOUND THEN
    RETURN pg_catalog.jsonb_build_object('result', 'not_found');
  END IF;

  SELECT pg_catalog.count(*)::integer
    INTO v_used
    FROM public.attendees a
   WHERE a.partner_id = p_partner_id
     AND a.status IN ('pending', 'approved');

  -- 1) Adres już aktywny na liście TEGO partnera.
  IF EXISTS (
    SELECT 1
      FROM public.attendees a
     WHERE a.event_id = p_event_id
       AND a.partner_id = p_partner_id
       AND pg_catalog.lower(pg_catalog.btrim(a.email)) = v_email
       AND a.status IN ('pending', 'approved')
  ) THEN
    RETURN pg_catalog.jsonb_build_object('result', 'already_yours', 'used', v_used, 'quota', v_quota);
  END IF;

  -- 2) Limit partnera — PRZED sprawdzeniem adresu w całym wydarzeniu (bez wyroczni zapisów).
  IF v_used >= v_quota THEN
    RETURN pg_catalog.jsonb_build_object('result', 'quota', 'used', v_used, 'quota', v_quota);
  END IF;

  -- 3) Limit planu.
  IF p_plan_limit IS NOT NULL THEN
    PERFORM pg_catalog.pg_advisory_xact_lock(
      pg_catalog.hashtextextended('plan_max_attendees:' || p_event_id::text, 0));
    SELECT pg_catalog.count(*)
      INTO v_count
      FROM public.attendees a
     WHERE a.event_id = p_event_id
       AND a.status <> 'rejected';
    IF v_count >= p_plan_limit THEN
      RETURN pg_catalog.jsonb_build_object('result', 'plan_limit', 'used', v_used, 'quota', v_quota);
    END IF;
  END IF;

  -- 4) Adres aktywny w wydarzeniu inną drogą (ten sam warunek co indeks attendees_event_email_active_key).
  IF EXISTS (
    SELECT 1
      FROM public.attendees a
     WHERE a.event_id = p_event_id
       AND pg_catalog.lower(pg_catalog.btrim(a.email)) = v_email
       AND a.status IN ('pending', 'approved')
  ) THEN
    RETURN pg_catalog.jsonb_build_object('result', 'unavailable', 'used', v_used, 'quota', v_quota);
  END IF;

  BEGIN
    INSERT INTO public.attendees (event_id, partner_id, first_name, last_name, email, status, networking_visible)
    VALUES (p_event_id, p_partner_id, NULLIF(pg_catalog.btrim(p_first_name), ''),
            NULLIF(pg_catalog.btrim(p_last_name), ''), v_email, 'approved', false)
    RETURNING id INTO v_id;
  EXCEPTION WHEN unique_violation THEN
    -- Równoległa rejestracja tym samym adresem wygrała wyścig.
    RETURN pg_catalog.jsonb_build_object('result', 'unavailable', 'used', v_used, 'quota', v_quota);
  END;

  RETURN pg_catalog.jsonb_build_object('result', 'added', 'attendee_id', v_id, 'used', v_used + 1, 'quota', v_quota);
END;
$$;

-- ── 4. Uprawnienia ─────────────────────────────────────────────────────────
REVOKE ALL ON FUNCTION public.add_partner_attendee(uuid, uuid, text, text, text, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.add_partner_attendee(uuid, uuid, text, text, text, integer) TO service_role;

RESET lock_timeout;
NOTIFY pgrst, 'reload schema';
