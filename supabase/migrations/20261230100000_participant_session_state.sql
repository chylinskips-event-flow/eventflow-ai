-- „Moje” dane uczestnika na stronie sesji jednym wywołaniem bazy.
--
-- Strona sesji (render) i odświeżanie …/state czytały osobno: głosy uczestnika na pytania sesji,
-- jego odpowiedź w otwartej ankiecie i jego ocenę sesji — do 3 zapytań (część po kolei) na każde
-- wyświetlenie. Funkcja zwraca wszystkie trzy naraz:
--   { "voted_question_ids": [uuid…], "poll_option_id": text|null, "feedback": {rating, comment}|null }
--
-- Bezpieczeństwo: p_attendee_id podaje WYŁĄCZNIE serwer — uczestnik z cookie sprawdzonego przez
-- getCurrentAttendee() (nigdy z danych od klienta). Dlatego tylko service_role; anon i authenticated
-- nie mogą jej wywołać. p_poll_id to otwarta ankieta tej sesji ze wspólnego stanu sali; odpowiedź
-- czytamy tylko wtedy, gdy ankieta należy do tej sesji.
--
-- Idempotentna (CREATE OR REPLACE). Zastosować w Supabase (SQL Editor). Bez niej aplikacja działa
-- jak dotąd (osobne zapytania), tylko z większą liczbą odczytów.

SET lock_timeout = '5s';

CREATE OR REPLACE FUNCTION public.participant_session_state(
  p_session_id uuid,
  p_attendee_id uuid,
  p_poll_id uuid DEFAULT NULL
)
RETURNS json
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT json_build_object(
    'voted_question_ids',
    COALESCE(
      (
        SELECT json_agg(v.question_id)
        FROM public.question_votes v
        JOIN public.questions q ON q.id = v.question_id
        WHERE v.attendee_id = p_attendee_id
          AND q.session_id = p_session_id
      ),
      '[]'::json
    ),
    'poll_option_id',
    (
      SELECT a.selected_option_id
      FROM public.poll_answers a
      JOIN public.polls p ON p.id = a.poll_id
      WHERE p_poll_id IS NOT NULL
        AND a.poll_id = p_poll_id
        AND a.attendee_id = p_attendee_id
        AND p.session_id = p_session_id
    ),
    'feedback',
    (
      SELECT json_build_object('rating', f.rating, 'comment', f.comment)
      FROM public.feedback f
      WHERE f.session_id = p_session_id
        AND f.attendee_id = p_attendee_id
    )
  );
$$;

REVOKE ALL ON FUNCTION public.participant_session_state(uuid, uuid, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.participant_session_state(uuid, uuid, uuid) TO service_role;

RESET lock_timeout;

NOTIFY pgrst, 'reload schema';
