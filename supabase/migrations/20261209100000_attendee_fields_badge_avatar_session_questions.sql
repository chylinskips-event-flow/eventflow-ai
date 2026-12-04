-- Obowiązkowe dane uczestnika, zdjęcie/inicjały na identyfikatorze, pytania z sali per sesja.
-- Idempotentna, kończy się NOTIFY pgrst.
--
--   • events.required_attendee_fields: pola profilu, które organizator ustawia jako obowiązkowe
--     przy rejestracji (poza imieniem, nazwiskiem i e-mailem, wymaganymi zawsze).
--   • events.badge_avatar: co drukować w kółku na identyfikatorze — zdjęcie albo inicjały
--     (domyślnie, jak dotąd), tylko zdjęcie, albo nic.
--   • sessions.questions_enabled: czy uczestnicy mogą zadawać pytania do tej sesji (domyślnie tak).

ALTER TABLE public.events
  ADD COLUMN IF NOT EXISTS required_attendee_fields text[] NOT NULL DEFAULT '{}';

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'events_required_attendee_fields_allowed') THEN
    ALTER TABLE public.events
      ADD CONSTRAINT events_required_attendee_fields_allowed CHECK (
        required_attendee_fields <@ ARRAY['company', 'job_title', 'industry', 'interests', 'goal']::text[]
      );
  END IF;
END $$;

ALTER TABLE public.events
  ADD COLUMN IF NOT EXISTS badge_avatar text NOT NULL DEFAULT 'zdjecie_lub_inicjaly';

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'events_badge_avatar_allowed') THEN
    ALTER TABLE public.events
      ADD CONSTRAINT events_badge_avatar_allowed CHECK (badge_avatar IN ('zdjecie_lub_inicjaly', 'zdjecie', 'brak'));
  END IF;
END $$;

ALTER TABLE public.sessions
  ADD COLUMN IF NOT EXISTS questions_enabled boolean NOT NULL DEFAULT true;

NOTIFY pgrst, 'reload schema';
