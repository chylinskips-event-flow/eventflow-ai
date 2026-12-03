-- Własna domena wydarzenia (funkcja planu custom_domain). Idempotentna, kończy się NOTIFY pgrst.
--
-- Model:
--   • event_custom_domains: jedna własna domena na wydarzenie (np. konferencja.firma.pl).
--     Domena jest globalnie unikalna. verified_at = Vercel potwierdził domenę i DNS wskazuje na nas.
--     Tabela RLS deny-all — zapis i odczyt tylko service_role z akcji serwera.
--   • event_slug_for_domain(): dla middleware (klucz anon) — z hosta robi adres wydarzenia.
--     Zwraca wyłącznie slug wydarzenia (który i tak jest publiczny pod eventro.pl/e/…),
--     'suspended' dla zawieszonego wydarzenia/organizacji, 'gone' dla usuniętego, NULL gdy domeny nie ma.

CREATE TABLE IF NOT EXISTS public.event_custom_domains (
  event_id        uuid PRIMARY KEY REFERENCES public.events(id) ON DELETE CASCADE,
  domain          text        NOT NULL,
  created_at      timestamptz NOT NULL DEFAULT now(),
  verified_at     timestamptz,
  last_checked_at timestamptz,
  CONSTRAINT event_custom_domains_domain_format CHECK (
    domain = lower(domain)
    AND char_length(domain) BETWEEN 4 AND 253
    AND domain ~ '^([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z][a-z0-9-]{0,61}[a-z0-9]$'
  )
);
CREATE UNIQUE INDEX IF NOT EXISTS event_custom_domains_domain_key ON public.event_custom_domains (domain);
ALTER TABLE public.event_custom_domains ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.event_custom_domains FROM anon, authenticated;
GRANT ALL ON TABLE public.event_custom_domains TO service_role;

CREATE OR REPLACE FUNCTION public.event_slug_for_domain(p_domain text)
RETURNS text
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_event public.events%ROWTYPE;
BEGIN
  SELECT e.* INTO v_event
  FROM public.event_custom_domains d
  JOIN public.events e ON e.id = d.event_id
  WHERE d.domain = lower(p_domain);

  IF NOT FOUND THEN
    RETURN NULL;
  END IF;
  IF v_event.deleted_at IS NOT NULL THEN
    RETURN 'gone';
  END IF;
  IF EXISTS (SELECT 1 FROM public.event_suspensions es WHERE es.event_id = v_event.id)
     OR EXISTS (SELECT 1 FROM public.organization_suspensions os WHERE os.organization_id = v_event.organization_id) THEN
    RETURN 'suspended';
  END IF;
  RETURN v_event.slug;
END;
$$;

REVOKE ALL ON FUNCTION public.event_slug_for_domain(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.event_slug_for_domain(text) TO anon, authenticated;

NOTIFY pgrst, 'reload schema';
