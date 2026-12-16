-- Odpowiedź w ankiecie jednym wywołaniem bazy (cała sala głosuje naraz).
--
-- Akcja answerPoll robiła osobno: odczyt wydarzenia, sesji, planu, ankiety i zapis odpowiedzi
-- (ok. 5 zapytań na kliknięcie). Przy 200 osobach w tej samej sekundzie to ok. 1000 zapytań i kolejka
-- w bazie. Funkcja sprawdza świeżo wydarzenie (nieusunięte, program nie czeka na premierę), sesję,
-- uczestnika, otwartą ankietę i opcję, a potem zapisuje odpowiedź — wszystko w jednym wywołaniu.
-- Tożsamość uczestnika (cookie) i plan (live_qa) sprawdza akcja przed wywołaniem.
--
-- Wynik (text): 'ok' | 'not_found' (wydarzenie, sesja albo uczestnik) | 'closed' | 'invalid_option'.
-- Opcja jak parsePollOptions w src/lib/engagement-core.ts: element tablicy z tekstowymi id i label.
-- Zmiana zdania dozwolona, dopóki ankieta jest otwarta. Kolejność: p_client_seq rośnie z każdym wyborem
-- na telefonie; zapis ze starszym numerem nie nadpisuje nowszego (telefon ponawia po zerwanym połączeniu,
-- a porzucone żądanie może dotrzeć do bazy później). Bez numeru (NULL) — ostatni zapis wygrywa, jak dotąd.
--
-- Idempotentna. Zastosować w Supabase (SQL Editor) PRZED scaleniem PR. Bez niej akcja działa
-- jak dotąd (wraca do zapytań po kolei), tylko wolniej.

ALTER TABLE public.poll_answers ADD COLUMN IF NOT EXISTS client_seq bigint;

DROP FUNCTION IF EXISTS public.answer_poll(uuid, uuid, uuid, uuid, text);

CREATE OR REPLACE FUNCTION public.answer_poll(
  p_attendee_id uuid,
  p_event_id uuid,
  p_session_id uuid,
  p_poll_id uuid,
  p_option_id text,
  p_client_seq bigint DEFAULT NULL
)
RETURNS text
LANGUAGE plpgsql
VOLATILE
SET search_path = ''
AS $$
DECLARE
  v_status text;
  v_options jsonb;
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM public.events e
    JOIN public.sessions s ON s.event_id = e.id
    JOIN public.attendees a ON a.event_id = e.id
    WHERE e.id = p_event_id
      AND s.id = p_session_id
      AND a.id = p_attendee_id
      AND a.status = 'approved'
      AND e.deleted_at IS NULL
      AND e.program_hidden IS NOT TRUE
  ) THEN
    RETURN 'not_found';
  END IF;

  SELECT p.status, p.options INTO v_status, v_options
  FROM public.polls p
  WHERE p.id = p_poll_id AND p.session_id = p_session_id AND p.event_id = p_event_id;
  IF v_status IS DISTINCT FROM 'open' THEN
    RETURN 'closed';
  END IF;

  IF jsonb_typeof(v_options) IS DISTINCT FROM 'array' OR NOT EXISTS (
    SELECT 1
    FROM jsonb_array_elements(v_options) o
    WHERE jsonb_typeof(o) = 'object'
      AND jsonb_typeof(o -> 'id') = 'string'
      AND jsonb_typeof(o -> 'label') = 'string'
      AND o ->> 'id' = p_option_id
  ) THEN
    RETURN 'invalid_option';
  END IF;

  -- Starszy numer niż zapisany: nic nie zmieniamy, ale to nie błąd (nowszy wybór już jest w bazie).
  INSERT INTO public.poll_answers (poll_id, attendee_id, selected_option_id, client_seq)
  VALUES (p_poll_id, p_attendee_id, p_option_id, p_client_seq)
  ON CONFLICT (poll_id, attendee_id) DO UPDATE
    SET selected_option_id = EXCLUDED.selected_option_id, client_seq = EXCLUDED.client_seq
    WHERE public.poll_answers.client_seq IS NULL
       OR EXCLUDED.client_seq IS NULL
       OR public.poll_answers.client_seq < EXCLUDED.client_seq;
  RETURN 'ok';
END;
$$;

REVOKE ALL ON FUNCTION public.answer_poll(uuid, uuid, uuid, uuid, text, bigint) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.answer_poll(uuid, uuid, uuid, uuid, text, bigint) TO service_role;

NOTIFY pgrst, 'reload schema';
