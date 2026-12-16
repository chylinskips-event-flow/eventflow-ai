-- Ogólny atomowy limit żądań (okno przesuwne). Idempotentna.
-- Pierwsze użycie: rejestracja uczestnika, bilet darmowy i płatny (zakres "registration").
-- Klucze to hashe SHA-256 liczone w aplikacji (zakres, rodzaj, wydarzenie, wartość): bez surowego e-maila i IP.
-- RLS bez polityk: tylko service_role (akcje serwera).

CREATE TABLE IF NOT EXISTS public.rate_limit_hits (
  id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  scope       text        NOT NULL,
  key_hash    text        NOT NULL,
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS rate_limit_hits_key_idx     ON public.rate_limit_hits (scope, key_hash, created_at);
CREATE INDEX IF NOT EXISTS rate_limit_hits_created_idx ON public.rate_limit_hits (created_at);
ALTER TABLE public.rate_limit_hits ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.rate_limit_hits FROM anon, authenticated;
GRANT ALL ON TABLE public.rate_limit_hits TO service_role;

-- Zwraca 0, gdy żądanie zapisano (wszystkie klucze poniżej limitu).
-- Zwraca n (1..), gdy wyczerpany jest limit klucza p_keys[n]; wtedy nic nie zapisuje (wszystko albo nic).
-- Blokady doradcze na każdy klucz, w posortowanej kolejności (bez zakleszczeń), serializują
-- równoległe żądania tego samego klucza. Klasa 724200 nie koliduje z 724101/724102 („Wejdź ponownie”).
CREATE OR REPLACE FUNCTION public.try_consume_rate_limit(
  p_scope          text,
  p_keys           text[],
  p_limits         int[],
  p_window_seconds int
) RETURNS integer
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
  v_since timestamptz := now() - make_interval(secs => p_window_seconds);
  v_key   text;
  v_i     int;
  v_count int;
BEGIN
  IF p_keys IS NULL OR coalesce(array_length(p_keys, 1), 0) = 0
     OR array_length(p_keys, 1) <> coalesce(array_length(p_limits, 1), -1) THEN
    RAISE EXCEPTION 'try_consume_rate_limit: keys/limits mismatch' USING ERRCODE = '22023';
  END IF;

  FOR v_key IN SELECT DISTINCT k FROM unnest(p_keys) AS k ORDER BY k LOOP
    PERFORM pg_advisory_xact_lock(724200, hashtext(p_scope || ':' || v_key));
  END LOOP;

  FOR v_i IN 1 .. array_length(p_keys, 1) LOOP
    SELECT count(*)::int INTO v_count
      FROM public.rate_limit_hits
     WHERE scope = p_scope AND key_hash = p_keys[v_i] AND created_at >= v_since;
    IF v_count >= p_limits[v_i] THEN
      RETURN v_i;
    END IF;
  END LOOP;

  INSERT INTO public.rate_limit_hits (scope, key_hash)
  SELECT p_scope, k FROM unnest(p_keys) AS k;

  -- Sprzątanie starych wierszy tych kluczy (indeks); pełne czyszczenie robi cron.
  DELETE FROM public.rate_limit_hits
   WHERE scope = p_scope AND key_hash = ANY (p_keys) AND created_at < now() - interval '1 day';

  RETURN 0;
END;
$$;

REVOKE ALL ON FUNCTION public.try_consume_rate_limit(text, text[], int[], int) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.try_consume_rate_limit(text, text[], int[], int) TO service_role;

NOTIFY pgrst, 'reload schema';
