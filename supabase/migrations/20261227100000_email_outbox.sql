-- Kolejka maili do uczestników (outbox): potwierdzenie rejestracji / biletu, oczekiwanie na
-- zatwierdzenie, odrzucenie. Akcja zapisuje wiersz i odpowiada od razu; wysyłka idzie po
-- odpowiedzi (after()), a zaległe i nieudane (błąd przejściowy) dosyła cron z ponowieniami.
-- Idempotentna. Zastosować w Supabase (SQL Editor) PRZED scaleniem PR — kod działa też bez niej
-- (wysyłka po odpowiedzi bez zapisu w kolejce).
-- RLS bez polityk: tylko service_role (akcje serwera).
-- payload: {to, firstName, templateType?, origin}; last_error: tylko kod błędu (bez adresów i treści).
-- id nadaje aplikacja (klucz idempotencji Resend outbox/<id> także w zapasowej wysyłce bez kolejki).
-- claim_id: token zajęcia, nowy przy każdym claim; wiersz kończy tylko przebieg z tym tokenem,
-- więc przebieg, któremu wygasła blokada, nie nadpisze wyniku przebiegu, który wiersz przejął.

CREATE TABLE IF NOT EXISTS public.email_outbox (
  id               uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  kind             text        NOT NULL
                   CHECK (kind IN ('attendee_confirmation', 'attendee_pending', 'attendee_rejected')),
  event_id         uuid        NOT NULL REFERENCES public.events (id) ON DELETE CASCADE,
  attendee_id      uuid        REFERENCES public.attendees (id) ON DELETE CASCADE,
  payload          jsonb       NOT NULL DEFAULT '{}'::jsonb,
  status           text        NOT NULL DEFAULT 'pending'
                   CHECK (status IN ('pending', 'sending', 'sent', 'failed', 'cancelled')),
  attempts         int         NOT NULL DEFAULT 0,
  next_attempt_at  timestamptz NOT NULL DEFAULT now(),
  locked_until     timestamptz,
  claim_id         uuid,
  last_error       text,
  created_at       timestamptz NOT NULL DEFAULT now(),
  sent_at          timestamptz
);
ALTER TABLE public.email_outbox ADD COLUMN IF NOT EXISTS claim_id uuid;
CREATE INDEX IF NOT EXISTS email_outbox_due_idx
  ON public.email_outbox (next_attempt_at) WHERE status IN ('pending', 'sending');
CREATE INDEX IF NOT EXISTS email_outbox_created_idx ON public.email_outbox (created_at);
CREATE INDEX IF NOT EXISTS email_outbox_event_idx   ON public.email_outbox (event_id);
ALTER TABLE public.email_outbox ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.email_outbox FROM anon, authenticated;
GRANT ALL ON TABLE public.email_outbox TO service_role;

-- Zajmuje do p_limit (1..50) wierszy gotowych do wysyłki: oczekujące, których termin minął,
-- oraz zawieszone w 'sending' (proces padł w trakcie — blokada wygasła). Opcjonalnie tylko p_id.
-- FOR UPDATE SKIP LOCKED: równoległe przebiegi (after() i cron) nie wezmą tego samego wiersza.
-- Zajęte wiersze dostają status 'sending', blokadę na 5 minut (z zapasem ponad najdłuższą wysyłkę
-- jednego maila), nowy claim_id i attempts + 1; funkcja je zwraca. Aplikacja zajmuje po jednym wierszu.
CREATE OR REPLACE FUNCTION public.claim_email_outbox(
  p_id    uuid DEFAULT NULL,
  p_limit int  DEFAULT 5
) RETURNS SETOF public.email_outbox
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
  v_limit int := least(greatest(coalesce(p_limit, 5), 1), 50);
BEGIN
  RETURN QUERY
  WITH due AS (
    SELECT o.id
      FROM public.email_outbox o
     WHERE (p_id IS NULL OR o.id = p_id)
       AND (
             (o.status = 'pending' AND o.next_attempt_at <= now())
          OR (o.status = 'sending' AND o.locked_until < now())
           )
     ORDER BY o.next_attempt_at
     LIMIT v_limit
     FOR UPDATE SKIP LOCKED
  )
  UPDATE public.email_outbox AS t
     SET status       = 'sending',
         locked_until = now() + interval '5 minutes',
         claim_id     = gen_random_uuid(),
         attempts     = t.attempts + 1
    FROM due
   WHERE t.id = due.id
  RETURNING t.*;
END;
$$;

REVOKE ALL ON FUNCTION public.claim_email_outbox(uuid, int) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.claim_email_outbox(uuid, int) TO service_role;

NOTIFY pgrst, 'reload schema';
