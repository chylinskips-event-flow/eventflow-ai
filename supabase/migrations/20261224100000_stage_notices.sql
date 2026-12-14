-- Mail do uczestników przy premierze etapu (event-stages.ts, stage-notice.ts).
--
-- stage_notice_runs: ostatni start wysyłki na etap wydarzenia (jeden wiersz na etap, zapis przez
--   upsert, więc równoległe starty dwóch etapów się nie nadpisują). started_at = granica kolejki
--   „Doślij”: osoby zapisane później widzą już treść. note = opcjonalny dopisek organizatora.
-- attendee_stage_notices: kto dostał mail o danym etapie. Wiersz jest zajmowany przed wysyłką
--   (klucz główny), więc dwie karty z tym samym przyciskiem nie wyślą maila podwójnie; po błędzie
--   wysyłki wiersz jest usuwany i osoba wraca do kolejki.
--
-- Idempotentna. Zastosować w Supabase (SQL Editor) PRZED scaleniem PR.

CREATE TABLE IF NOT EXISTS public.stage_notice_runs (
  event_id uuid NOT NULL REFERENCES public.events(id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('program', 'partners')),
  started_at timestamptz NOT NULL DEFAULT now(),
  note text CHECK (note IS NULL OR char_length(note) <= 600),
  PRIMARY KEY (event_id, kind)
);

CREATE TABLE IF NOT EXISTS public.attendee_stage_notices (
  attendee_id uuid NOT NULL REFERENCES public.attendees(id) ON DELETE CASCADE,
  event_id uuid NOT NULL REFERENCES public.events(id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('program', 'partners')),
  sent_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (attendee_id, kind)
);

CREATE INDEX IF NOT EXISTS idx_attendee_stage_notices_event ON public.attendee_stage_notices (event_id, kind);

-- Tylko serwer (service_role); bez dostępu z przeglądarki.
ALTER TABLE public.stage_notice_runs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.attendee_stage_notices ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.stage_notice_runs FROM anon, authenticated;
REVOKE ALL ON TABLE public.attendee_stage_notices FROM anon, authenticated;
GRANT ALL ON TABLE public.stage_notice_runs TO service_role;
GRANT ALL ON TABLE public.attendee_stage_notices TO service_role;

NOTIFY pgrst, 'reload schema';
