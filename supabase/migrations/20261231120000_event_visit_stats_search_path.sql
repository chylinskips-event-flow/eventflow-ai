-- event_visit_stats (20261214100000) działa jako SECURITY DEFINER z search_path = public.
-- Wszystkie odwołania w treści są kwalifikowane (public.event_page_visits) albo wbudowane
-- (pg_catalog), więc pusty search_path nie zmienia wyniku, a zamyka podmianę obiektów przez
-- schemat ze ścieżki — jak w nowszych funkcjach. Treść, wynik i uprawnienia bez zmian.
--
-- Idempotentna: ALTER FUNCTION … SET nadpisuje ustawienie przy każdym uruchomieniu.

SET lock_timeout = '5s';

ALTER FUNCTION public.event_visit_stats(uuid, timestamptz, text) SET search_path = '';

RESET lock_timeout;

NOTIFY pgrst, 'reload schema';
