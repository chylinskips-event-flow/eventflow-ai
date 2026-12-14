-- Limit pytań na osobę i sesję (10) pilnowany w bazie.
--
-- Akcja askQuestion liczyła pytania, a potem wstawiała nowe — równoczesne wysłania (np. 20 naraz)
-- widziały ten sam stan i wszystkie przechodziły. Wyzwalacz BEFORE INSERT bierze blokadę
-- transakcyjną na parę (sesja, uczestnik), więc kolejne wstawienia tej pary czekają, aż poprzednie
-- się zakończy, i liczą już z nim. Inne osoby i sesje nie czekają.
-- Przekroczenie: błąd P0001 z komunikatem 'question_limit_reached' (akcja pokazuje zwykły komunikat).
-- Limit musi być równy MAX_QUESTIONS_PER_ATTENDEE w src/lib/engagement-core.ts.
-- Pytania już zadane ponad limit zostają (wyzwalacz sprawdza tylko nowe).
--
-- Idempotentna. Zastosować w Supabase (SQL Editor) PRZED scaleniem PR.

CREATE OR REPLACE FUNCTION public.enforce_question_limit()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
DECLARE
  v_limit constant integer := 10;
  v_count integer;
BEGIN
  PERFORM pg_advisory_xact_lock(
    hashtextextended('questions:' || NEW.session_id::text || ':' || NEW.attendee_id::text, 0)
  );
  SELECT count(*) INTO v_count
  FROM public.questions
  WHERE session_id = NEW.session_id AND attendee_id = NEW.attendee_id;
  IF v_count >= v_limit THEN
    RAISE EXCEPTION 'question_limit_reached' USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.enforce_question_limit() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS enforce_question_limit ON public.questions;
CREATE TRIGGER enforce_question_limit
  BEFORE INSERT ON public.questions
  FOR EACH ROW EXECUTE FUNCTION public.enforce_question_limit();

-- Liczenie pytań pary (sesja, uczestnik) bez przeglądania całej sesji.
CREATE INDEX IF NOT EXISTS idx_questions_session_attendee ON public.questions (session_id, attendee_id);
