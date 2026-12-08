-- Strona wydarzenia u organizatora: gdy organizator ma własną stronę wydarzenia, goście
-- wchodzący na /e/{slug} trafiają na nią, a Eventro obsługuje rejestrację, bilety, panel
-- uczestnika i dzień wydarzenia. Idempotentna. Zastosować w Supabase PRZED scaleniem PR
-- (kod czyta i zapisuje kolumnę external_site_url).
--
-- Tylko https, do 500 znaków. Pozostałe reguły (np. zakaz adresu w domenie Eventro) pilnuje
-- aplikacja przy zapisie.

ALTER TABLE public.events
  ADD COLUMN IF NOT EXISTS external_site_url text;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'events_external_site_url_check'
      AND conrelid = 'public.events'::regclass
  ) THEN
    ALTER TABLE public.events
      ADD CONSTRAINT events_external_site_url_check
      CHECK (
        external_site_url IS NULL
        OR (external_site_url ~ '^https://' AND char_length(external_site_url) <= 500)
      );
  END IF;
END;
$$;

NOTIFY pgrst, 'reload schema';
