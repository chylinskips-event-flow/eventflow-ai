-- 1) Potwierdzenie własności własnej domeny rekordem TXT.
--    Organizator dodaje TXT „_eventro.<domena>” = „eventro-verify=<token>”. Dopóki tego nie zrobi,
--    domena nie kieruje na wydarzenie (event_slug_for_domain zwraca NULL). Chroni przed przejęciem
--    domeny, której DNS wciąż wskazuje na Vercel po odłączeniu przez poprzedniego właściciela.
--    Domeny już działające (verified_at) uznajemy za potwierdzone.
-- 2) Dzienne limity użycia na organizację (API, asystent AI) — trwałe, wspólne dla wszystkich
--    instancji serwera. consume_usage() atomowo zwiększa licznik, jeśli nie przekroczono limitu.
-- Idempotentna, kończy się NOTIFY pgrst.

ALTER TABLE public.event_custom_domains
  ADD COLUMN IF NOT EXISTS ownership_token text NOT NULL DEFAULT replace(gen_random_uuid()::text, '-', ''),
  ADD COLUMN IF NOT EXISTS ownership_verified_at timestamptz;

UPDATE public.event_custom_domains
SET ownership_verified_at = verified_at
WHERE ownership_verified_at IS NULL AND verified_at IS NOT NULL;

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
  WHERE d.domain = lower(p_domain)
    AND d.ownership_verified_at IS NOT NULL;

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

CREATE TABLE IF NOT EXISTS public.usage_counters (
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  kind            text NOT NULL,
  day             date NOT NULL,
  count           integer NOT NULL DEFAULT 0,
  PRIMARY KEY (organization_id, kind, day)
);
ALTER TABLE public.usage_counters ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.usage_counters FROM anon, authenticated;
GRANT ALL ON TABLE public.usage_counters TO service_role;

CREATE OR REPLACE FUNCTION public.consume_usage(p_org uuid, p_kind text, p_limit integer)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_count integer;
BEGIN
  INSERT INTO public.usage_counters AS u (organization_id, kind, day, count)
  VALUES (p_org, p_kind, (now() AT TIME ZONE 'Europe/Warsaw')::date, 1)
  ON CONFLICT (organization_id, kind, day)
  DO UPDATE SET count = u.count + 1
  WHERE u.count < p_limit
  RETURNING u.count INTO v_count;
  RETURN v_count IS NOT NULL;
END;
$$;

REVOKE ALL ON FUNCTION public.consume_usage(uuid, text, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.consume_usage(uuid, text, integer) TO service_role;

NOTIFY pgrst, 'reload schema';
