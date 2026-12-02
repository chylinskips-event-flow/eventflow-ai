-- Dodatkowe wejścia w jednym wydarzeniu (np. „Bankiet”) obok wejścia głównego (recepcja).
-- Idempotentna, kończy się NOTIFY pgrst.
--
-- Model:
--   • Wejście główne zostaje bez zmian: recepcja i attendees.checked_in_at.
--   • event_access_levels: dodatkowe wejście z własnym linkiem obsługi i opcjonalnym limitem miejsc
--     (capacity NULL = lista otwarta, bez limitu).
--   • attendee_access: lista uprawnionych (nadaje organizator) i godzina wejścia.
--     Jeden kod QR na osobę: punkt kontroli rozpoznaje uczestnika po attendees.check_in_token
--     i sprawdza, czy ma uprawnienie. Wejście na dodatkowe wejście nie wymaga wcześniejszego
--     zameldowania na recepcji.
--   • Limit pilnują funkcje niżej (blokada wiersza wejścia), więc dwa równoczesne nadania
--     nie przekroczą liczby miejsc.
--   • Usunięcie uczestnika usuwa jego uprawnienia (kaskada) i zwalnia miejsce.
-- Obie tabele: RLS deny-all (bez polityk) — zapis i odczyt tylko service_role z akcji serwera.

CREATE TABLE IF NOT EXISTS public.event_access_levels (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  event_id     uuid        NOT NULL REFERENCES public.events(id) ON DELETE CASCADE,
  name         text        NOT NULL,
  capacity     integer,                                      -- NULL = bez limitu
  access_token text        DEFAULT gen_random_uuid()::text,  -- NULL = link obsługi wyłączony
  created_at   timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT event_access_levels_name_length CHECK (char_length(name) BETWEEN 1 AND 80),
  CONSTRAINT event_access_levels_capacity_positive CHECK (capacity IS NULL OR capacity BETWEEN 1 AND 100000)
);
CREATE INDEX IF NOT EXISTS event_access_levels_event_idx ON public.event_access_levels (event_id);
CREATE UNIQUE INDEX IF NOT EXISTS event_access_levels_access_token_key
  ON public.event_access_levels (access_token) WHERE access_token IS NOT NULL;
ALTER TABLE public.event_access_levels ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.event_access_levels FROM anon, authenticated;
GRANT ALL ON TABLE public.event_access_levels TO service_role;

CREATE TABLE IF NOT EXISTS public.attendee_access (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  access_level_id uuid        NOT NULL REFERENCES public.event_access_levels(id) ON DELETE CASCADE,
  attendee_id     uuid        NOT NULL REFERENCES public.attendees(id) ON DELETE CASCADE,
  granted_at      timestamptz NOT NULL DEFAULT now(),
  checked_in_at   timestamptz,
  checked_in_by   text,                                      -- organizer | staff
  CONSTRAINT attendee_access_checked_in_by CHECK (checked_in_by IS NULL OR checked_in_by IN ('organizer', 'staff'))
);
CREATE UNIQUE INDEX IF NOT EXISTS attendee_access_level_attendee_key
  ON public.attendee_access (access_level_id, attendee_id);
CREATE INDEX IF NOT EXISTS attendee_access_attendee_idx ON public.attendee_access (attendee_id);
ALTER TABLE public.attendee_access ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.attendee_access FROM anon, authenticated;
GRANT ALL ON TABLE public.attendee_access TO service_role;

-- ---------------------------------------------------------------------------
-- Nadanie uprawnień z kontrolą limitu (wszystko albo nic).
-- Pomija osoby spoza wydarzenia, niezatwierdzone i już uprawnione.
-- Wynik: {"ok":true,"granted":n} albo {"ok":false,"error":"not_found"|"capacity","remaining":n}.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.grant_event_access(p_level_id uuid, p_attendee_ids uuid[])
RETURNS jsonb
LANGUAGE plpgsql
VOLATILE
SET search_path = ''
AS $$
DECLARE
  v_event_id uuid;
  v_capacity integer;
  v_used     integer;
  v_new      uuid[];
BEGIN
  SELECT l.event_id, l.capacity INTO v_event_id, v_capacity
    FROM public.event_access_levels AS l
   WHERE l.id = p_level_id
     FOR UPDATE;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'error', 'not_found');
  END IF;

  SELECT coalesce(array_agg(a.id), '{}') INTO v_new
    FROM public.attendees AS a
   WHERE a.id = ANY (p_attendee_ids)
     AND a.event_id = v_event_id
     AND a.status = 'approved'
     AND NOT EXISTS (
       SELECT 1 FROM public.attendee_access AS x
        WHERE x.access_level_id = p_level_id AND x.attendee_id = a.id
     );

  IF v_capacity IS NOT NULL THEN
    SELECT count(*) INTO v_used FROM public.attendee_access AS x WHERE x.access_level_id = p_level_id;
    IF v_used + cardinality(v_new) > v_capacity THEN
      RETURN jsonb_build_object('ok', false, 'error', 'capacity', 'remaining', greatest(v_capacity - v_used, 0));
    END IF;
  END IF;

  INSERT INTO public.attendee_access (access_level_id, attendee_id)
  SELECT p_level_id, unnest(v_new)
  ON CONFLICT (access_level_id, attendee_id) DO NOTHING;

  RETURN jsonb_build_object('ok', true, 'granted', cardinality(v_new));
END;
$$;

REVOKE ALL ON FUNCTION public.grant_event_access(uuid, uuid[]) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.grant_event_access(uuid, uuid[]) TO service_role;

-- ---------------------------------------------------------------------------
-- Zmiana limitu: nie niżej niż liczba już nadanych uprawnień. NULL = bez limitu.
-- Wynik: {"ok":true} albo {"ok":false,"error":"not_found"|"below_granted","granted":n}.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.set_event_access_capacity(p_level_id uuid, p_capacity integer)
RETURNS jsonb
LANGUAGE plpgsql
VOLATILE
SET search_path = ''
AS $$
DECLARE
  v_used integer;
BEGIN
  PERFORM 1 FROM public.event_access_levels AS l WHERE l.id = p_level_id FOR UPDATE;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'error', 'not_found');
  END IF;

  IF p_capacity IS NOT NULL THEN
    SELECT count(*) INTO v_used FROM public.attendee_access AS x WHERE x.access_level_id = p_level_id;
    IF p_capacity < v_used THEN
      RETURN jsonb_build_object('ok', false, 'error', 'below_granted', 'granted', v_used);
    END IF;
  END IF;

  UPDATE public.event_access_levels SET capacity = p_capacity WHERE id = p_level_id;
  RETURN jsonb_build_object('ok', true);
END;
$$;

REVOKE ALL ON FUNCTION public.set_event_access_capacity(uuid, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.set_event_access_capacity(uuid, integer) TO service_role;

NOTIFY pgrst, 'reload schema';
