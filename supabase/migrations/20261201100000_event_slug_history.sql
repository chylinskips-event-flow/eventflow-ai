-- Historia adresów wydarzeń: po zmianie sluga stary adres /e/{stary}/… przekierowuje na nowy.
-- Idempotentna. Zastosować w Supabase PRZED scaleniem PR (kod czyta tabelę i funkcję; bez nich
-- przekierowań po prostu nie ma — błąd funkcji middleware traktuje jak „ok”).
--
-- Wiersz = jeden dawny adres. Unikalny old_slug: dawny adres należy do jednego wydarzenia
-- (ostatniego, które go używało). Aplikacja nie pozwala innym wydarzeniom zająć dawnego adresu,
-- a samo wydarzenie może do niego wrócić (wtedy wiersz jest usuwany).
-- RLS bez polityk: zapis i odczyt tylko service_role (server actions) i funkcja SECURITY DEFINER.

CREATE TABLE IF NOT EXISTS public.event_slug_history (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  event_id uuid NOT NULL REFERENCES public.events (id) ON DELETE CASCADE,
  old_slug text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS event_slug_history_old_slug_key ON public.event_slug_history (old_slug);
CREATE INDEX IF NOT EXISTS idx_event_slug_history_event_id ON public.event_slug_history (event_id);

ALTER TABLE public.event_slug_history ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.event_slug_history FROM anon, authenticated;

-- Stan trasy /e/{slug} dla middleware (jedno zapytanie zamiast is_event_suspended):
--   'ok'                — wydarzenie istnieje i nie jest zawieszone albo adres nieznany (404 robi strona),
--   'suspended'         — wydarzenie lub organizacja zawieszone,
--   'redirect:{slug}'   — dawny adres istniejącego, niezawieszonego i opublikowanego wydarzenia.
-- Zwraca wyłącznie bieżący slug wydarzenia, którego strona i tak jest publiczna (nie szkicu:
-- strona szkicu ukrywa nazwę, a slug zwykle ją zawiera).
CREATE OR REPLACE FUNCTION public.event_route_status(p_slug text)
RETURNS text
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_event public.events%ROWTYPE;
BEGIN
  SELECT * INTO v_event FROM public.events e WHERE e.slug = p_slug;

  IF NOT FOUND THEN
    SELECT e.* INTO v_event
    FROM public.event_slug_history h
    JOIN public.events e ON e.id = h.event_id
    WHERE h.old_slug = p_slug
      AND e.deleted_at IS NULL;
    IF NOT FOUND THEN
      RETURN 'ok';
    END IF;
  END IF;

  IF EXISTS (SELECT 1 FROM public.event_suspensions es WHERE es.event_id = v_event.id)
     OR EXISTS (SELECT 1 FROM public.organization_suspensions os WHERE os.organization_id = v_event.organization_id) THEN
    RETURN 'suspended';
  END IF;

  IF v_event.slug <> p_slug AND v_event.status <> 'draft' THEN
    RETURN 'redirect:' || v_event.slug;
  END IF;

  RETURN 'ok';
END;
$$;

REVOKE ALL ON FUNCTION public.event_route_status(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.event_route_status(text) TO anon, authenticated;

NOTIFY pgrst, 'reload schema';
