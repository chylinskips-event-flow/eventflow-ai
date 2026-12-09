-- Naprawa triggera events_series_same_org: sporadyczne „permission denied for table event_series”
-- przy tworzeniu i zapisie wydarzeń.
--
-- Warunek `NEW.series_id IS NOT NULL AND NOT EXISTS (SELECT … FROM event_series …)` działał tylko
-- przez pierwsze wykonania na danym połączeniu (plan z wartością NULL pomijał zapytanie). Po
-- przejściu PL/pgSQL na plan ogólny podzapytanie wymagało prawa SELECT do event_series, którego
-- rola authenticated nie ma (tabela tylko dla service_role) — zapis wydarzenia był odrzucany (42501).
--
-- Teraz: wcześniejszy powrót, gdy wydarzenie nie należy do serii, a sprawdzenie serii z prawami
-- właściciela funkcji (SECURITY DEFINER, pusty search_path — tylko pełne nazwy).

CREATE OR REPLACE FUNCTION public.events_series_same_org()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF NEW.series_id IS NULL THEN
    RETURN NEW;
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.event_series s
    WHERE s.id = NEW.series_id AND s.organization_id = NEW.organization_id
  ) THEN
    RAISE EXCEPTION 'series belongs to another organization' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.events_series_same_org() FROM PUBLIC, anon, authenticated;

NOTIFY pgrst, 'reload schema';
