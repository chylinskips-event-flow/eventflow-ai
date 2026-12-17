-- Drobne poprawki bazy: gorący wiersz pytania przy głosowaniu, zbędne indeksy, licznik galerii.
-- Idempotentna (DROP ... IF EXISTS, CREATE ... IF NOT EXISTS): można uruchomić ponownie.
-- Bez zmian danych, funkcji i uprawnień; kod aplikacji bez zmian.
-- Zastosować w Supabase (SQL Editor), najlepiej poza trwającym wydarzeniem.
-- SQL Editor wykonuje skrypt w jednej transakcji, dlatego zwykły CREATE/DROP INDEX
-- (nie CONCURRENTLY). DROP INDEX i zmiana wyzwalacza krótko blokują zapis do tabeli aż do końca
-- skryptu; lock_timeout przerywa skrypt po kilku sekundach, jeśli tabela jest zajęta przez długą
-- transakcję — wtedy całość się wycofuje i wystarczy powtórzyć.

SET lock_timeout = '5s';

-- 1. Głos na pytanie: wyzwalacz question_votes_sync_count robi UPDATE questions SET vote_count.
--    Dotąd set_updated_at odpalał się przy każdym UPDATE, więc każdy głos bumpował też updated_at.
--    Teraz updated_at zmienia się tylko przy zmianie kolumn edytowanych przez ludzi (treść,
--    status, anonimowość, adresat pytania) oraz kolumn powiązań (kaskady / przeniesienia).
--    vote_count celowo poza listą. Nic w aplikacji ani w funkcjach SQL nie czyta
--    questions.updated_at (kolejność i odświeżanie Q&A opierają się na vote_count i created_at).
--    Ta sama funkcja public.set_updated_at(), zmienia się tylko warunek odpalenia.
DROP TRIGGER IF EXISTS set_updated_at ON public.questions;
CREATE TRIGGER set_updated_at
  BEFORE UPDATE OF content, status, is_anonymous, target_speaker_id, session_id, attendee_id
  ON public.questions
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

--    Wolne miejsce na stronach, żeby nowa wersja wiersza po głosie mieściła się na tej samej
--    stronie (aktualizacja HOT: vote_count i updated_at nie są indeksowane, więc bez nowych
--    wpisów w indeksach). Dotyczy nowych stron; istniejące wypełnią się z czasem (lub po
--    VACUUM FULL, którego tu celowo nie robimy).
ALTER TABLE public.questions SET (fillfactor = 80);

-- 2. Zbędne indeksy — każdy zapis (głos, odpowiedź w ankiecie, rejestracja) aktualizował je
--    na próżno. Sprawdzone względem wszystkich migracji:
--    * idx_question_votes_question_id (question_id): pokrywa go klucz główny
--      question_votes (question_id, attendee_id) — ta sama kolumna wiodąca.
--    * idx_poll_answers_poll_id (poll_id): pokrywa go klucz główny poll_answers (poll_id, attendee_id).
--    * idx_attendees_qr_code_token (qr_code_token): duplikat indeksu ograniczenia UNIQUE
--      attendees_qr_code_token_key na tej samej kolumnie.
--    * idx_attendees_email (email): każde zapytanie po e-mailu uczestnika filtruje też po
--      event_id (ilike w API, rejestracji i linku dostępu), a zwykły indeks btree nie obsługuje
--      ilike; duplikaty pilnuje attendees_event_email_active_key (event_id, lower(btrim(email))).
--    * idx_questions_session_id (session_id): pokrywają go idx_questions_session_status
--      (session_id, status) i idx_questions_session_attendee (session_id, attendee_id).
DROP INDEX IF EXISTS public.idx_question_votes_question_id;
DROP INDEX IF EXISTS public.idx_poll_answers_poll_id;
DROP INDEX IF EXISTS public.idx_attendees_qr_code_token;
DROP INDEX IF EXISTS public.idx_attendees_email;
DROP INDEX IF EXISTS public.idx_questions_session_id;

-- 3. gallery_usage (każde rozpoczęcie wysyłki zdjęcia) sumuje bajty wszystkich galerii platformy:
--    WHERE status = 'ready' OR (status = 'uploading' AND created_at >= p_stale_before),
--    czytając event_id, size_bytes i original_bytes. Indeks częściowy bez zdjęć 'failed',
--    z kolumnami warunku w kluczu i resztą w INCLUDE, pozwala policzyć to skanem samego indeksu
--    (index-only scan), bez czytania wierszy tabeli z ścieżkami plików i hashami.
--    Zmiana hidden (ukrycie zdjęcia) nie dotyka tych kolumn, więc nadal jest aktualizacją HOT.
CREATE INDEX IF NOT EXISTS event_photos_usage_idx
  ON public.event_photos (status, created_at)
  INCLUDE (event_id, size_bytes, original_bytes)
  WHERE status IN ('ready', 'uploading');

RESET lock_timeout;
