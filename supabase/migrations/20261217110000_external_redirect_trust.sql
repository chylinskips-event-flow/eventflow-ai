-- Zaufani organizatorzy: tylko ich wydarzenia z ustawioną stroną u organizatora
-- (events.external_site_url) przekierowują gości od razu (307). Pozostałe pokazują stronę
-- pośrednią z widocznym adresem docelowym i przyciskiem „Przejdź”, żeby adres eventro.pl/e/…
-- nie był ukrytym przekierowaniem na dowolną stronę.
-- Zatwierdza operator platformy (panel operatora, wpis w audycie).
-- Idempotentna. Zastosować w Supabase PRZED scaleniem PR (razem z 20261217100000).
--
-- Osobna tabela (jak organization_suspensions), a nie kolumna w organizations: organizator nie
-- może jej zmienić. RLS bez polityk: odczyt i zapis tylko service_role.

CREATE TABLE IF NOT EXISTS public.organization_redirect_trust (
  organization_id uuid PRIMARY KEY REFERENCES public.organizations (id) ON DELETE CASCADE,
  trusted_by uuid REFERENCES auth.users (id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.organization_redirect_trust ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.organization_redirect_trust FROM anon, authenticated;

NOTIFY pgrst, 'reload schema';
