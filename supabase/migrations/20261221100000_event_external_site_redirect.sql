-- Przekierowanie gości na stronę organizatora (przełącznik przy „Mam własną stronę wydarzenia”).
--
-- external_site_redirect — gdy true, gość wchodzący na /e/{slug} trafia na events.external_site_url
--   (zatwierdzona organizacja: od razu, 307; pozostałe: strona pośrednia z adresem i przyciskiem
--   „Przejdź”). Domyślnie false: strona w Eventro zostaje główną, a adres jest tylko linkiem
--   „Oficjalna strona wydarzenia” (jak dotąd).
-- organization_redirect_trust — organizacje zatwierdzone przez operatora do przekierowania od
--   razu. Osobna tabela (organizator nie może jej zmienić), RLS bez polityk: tylko service_role.
--   Na produkcji już istnieje (migracja z zamkniętego PR #65); IF NOT EXISTS ją pomija.
-- events_external_site_url_check — tylko https, do 500 znaków (tak jest na produkcji). Lokalnie
--   i w nowych bazach migracja 20261217100000 zakładała http(s); ujednolicamy. Gdy w bazie są
--   adresy http://, migracja przerywa się bez zmian — sprawdzenie (tylko odczyt):
--     SELECT count(*) FROM public.events WHERE external_site_url !~ '^https://';
--
-- Idempotentna. Zastosować w Supabase (SQL Editor) PRZED scaleniem PR.

ALTER TABLE public.events
  ADD COLUMN IF NOT EXISTS external_site_redirect boolean NOT NULL DEFAULT false;

DO $$
DECLARE
  v_def text;
BEGIN
  SELECT pg_get_constraintdef(oid) INTO v_def
  FROM pg_constraint
  WHERE conname = 'events_external_site_url_check' AND conrelid = 'public.events'::regclass;

  IF v_def IS NULL OR position('^https://''' IN v_def) = 0 THEN
    IF EXISTS (SELECT 1 FROM public.events WHERE external_site_url IS NOT NULL AND external_site_url !~ '^https://') THEN
      RAISE EXCEPTION 'Są adresy własnej strony bez https:// — popraw je przed migracją (zapytanie w nagłówku).';
    END IF;
    IF v_def IS NOT NULL THEN
      ALTER TABLE public.events DROP CONSTRAINT events_external_site_url_check;
    END IF;
    ALTER TABLE public.events
      ADD CONSTRAINT events_external_site_url_check
      CHECK (external_site_url IS NULL OR (external_site_url ~ '^https://' AND char_length(external_site_url) <= 500));
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'events_external_site_redirect_url_check' AND conrelid = 'public.events'::regclass
  ) THEN
    ALTER TABLE public.events
      ADD CONSTRAINT events_external_site_redirect_url_check
      CHECK (NOT external_site_redirect OR external_site_url IS NOT NULL);
  END IF;
END;
$$;

CREATE TABLE IF NOT EXISTS public.organization_redirect_trust (
  organization_id uuid PRIMARY KEY REFERENCES public.organizations (id) ON DELETE CASCADE,
  trusted_by uuid REFERENCES auth.users (id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.organization_redirect_trust ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.organization_redirect_trust FROM anon, authenticated;
GRANT ALL ON TABLE public.organization_redirect_trust TO service_role;

NOTIFY pgrst, 'reload schema';
