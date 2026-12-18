-- Retencja statystyk strony wydarzenia (event_page_visits). Idempotentna, można uruchomić ponownie.
--
-- Panel statystyk czyta najwyżej 90 dni wstecz (STATS_RANGES w src/lib/page-visits-core.ts),
-- więc codzienny cron (/api/cron/cancel-pending-orders → purgeOldPageVisits) usuwa wiersze
-- starsze niż VISIT_RETENTION_DAYS = 100 dni. Wyniki panelu się nie zmieniają.
--
-- Indeks na created_at: zwykły btree, nie BRIN. Tabela jest tylko dopisywana, ale codzienne
-- usuwanie najstarszych wierszy zwalnia miejsce na początku tabeli, które VACUUM oddaje nowym
-- wstawieniom. Kolejność fizyczna przestaje wtedy odpowiadać czasowi, zakresy BRIN obejmują
-- i stare, i nowe daty, a indeks przestaje cokolwiek odfiltrowywać. Btree zostaje dokładny
-- i jest tym samym wzorcem co rate_limit_hits_created_idx. Istniejący indeks
-- (event_id, created_at) nie pomaga zapytaniu po samym created_at.
--
-- Zwykły CREATE INDEX (nie CONCURRENTLY), bo SQL Editor wykonuje skrypt w jednej transakcji.
-- Na czas budowy blokuje zapis odsłon; tabela jest mała (od 14.12.2026), a lock_timeout
-- przerywa skrypt po kilku sekundach, jeśli tabela jest zajęta — wystarczy powtórzyć.
--
-- Uprawnienia: tabela powstała bez jawnych REVOKE/GRANT, więc anon i authenticated mają
-- uprawnienia domyślne (20260619000000_baseline_default_privileges.sql); dostęp blokowało
-- tylko RLS bez polityk. Zapis i odczyt idą wyłącznie przez service_role (route /visit,
-- RPC event_visit_stats jako SECURITY DEFINER, testy E2E przez klucz serwisowy), więc
-- zabieramy uprawnienia anon/authenticated tak jak przy rate_limit_hits i email_outbox.

SET lock_timeout = '5s';

CREATE INDEX IF NOT EXISTS event_page_visits_created_idx
  ON public.event_page_visits (created_at);

REVOKE ALL ON TABLE public.event_page_visits FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.event_page_visits TO service_role;

RESET lock_timeout;

NOTIFY pgrst, 'reload schema';
