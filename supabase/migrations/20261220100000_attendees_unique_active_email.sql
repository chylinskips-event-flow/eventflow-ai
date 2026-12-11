-- Jeden aktywny uczestnik (oczekujący lub zatwierdzony) na adres e-mail w wydarzeniu.
-- Aplikacja sprawdzała duplikat przed zapisem, ale dwa zgłoszenia wysłane naraz (podwójne
-- kliknięcie, kilka kart, równoległy import) tworzyły kilka rekordów. Teraz pilnuje tego baza:
-- drugi zapis kończy się błędem 23505, a aplikacja traktuje go jak „już zarejestrowany”.
-- Odrzucony uczestnik nadal może zarejestrować się ponownie (indeks obejmuje tylko pending/approved).
--
-- Zastosować w Supabase PRZED scaleniem PR. Najpierw sprawdzić istniejące duplikaty (tylko odczyt):
--   SELECT event_id, lower(btrim(email)) AS email, count(*)
--   FROM public.attendees
--   WHERE status IN ('pending', 'approved') AND email IS NOT NULL AND btrim(email) <> ''
--   GROUP BY 1, 2 HAVING count(*) > 1;
-- Jeśli są wiersze, migracja przerwie się z komunikatem — duplikaty trzeba najpierw rozwiązać
-- (np. odrzucić nowszy rekord bez biletu), bo indeksu nie da się utworzyć na zdublowanych danych.
-- Idempotentna.

DO $$
DECLARE
  v_groups integer;
BEGIN
  SELECT count(*) INTO v_groups
  FROM (
    SELECT 1
    FROM public.attendees
    WHERE status IN ('pending', 'approved') AND email IS NOT NULL AND btrim(email) <> ''
    GROUP BY event_id, lower(btrim(email))
    HAVING count(*) > 1
  ) d;
  IF v_groups > 0 THEN
    RAISE EXCEPTION 'Są zdublowani aktywni uczestnicy (% adresów w wydarzeniach). Rozwiąż je przed utworzeniem indeksu — zapytanie w nagłówku migracji.', v_groups;
  END IF;
END;
$$;

CREATE UNIQUE INDEX IF NOT EXISTS attendees_event_email_active_key
  ON public.attendees (event_id, lower(btrim(email)))
  WHERE status IN ('pending', 'approved') AND email IS NOT NULL AND btrim(email) <> '';

NOTIFY pgrst, 'reload schema';
