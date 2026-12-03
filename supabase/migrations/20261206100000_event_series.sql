-- Serie i edycje wydarzeń (funkcja planu multi_edition). Idempotentna, kończy się NOTIFY pgrst.
--
-- Model:
--   • event_series: seria wydarzeń organizacji (np. „Łódź Tech Forum”), edycje = wydarzenia z series_id.
--   • events.series_id: przynależność do serii (NULL = pojedyncze wydarzenie). Seria musi należeć
--     do tej samej organizacji co wydarzenie (trigger) — organizator nie podepnie cudzej serii.
--   • clone_event_edition(): nowa edycja jako kopia wydarzenia w jednej transakcji (wszystko albo nic).
--     Nigdy nie kopiuje uczestników, zamówień, kodów rabatowych, zdjęć, pytań, kontaktów ani
--     statystyk. Daty (agenda, sprzedaż biletów, logistyka) przesuwa o różnicę terminów.
-- event_series: RLS deny-all — odczyt i zapis tylko service_role z akcji serwera (po sprawdzeniu właściciela).

CREATE TABLE IF NOT EXISTS public.event_series (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid        NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  name            text        NOT NULL,
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT event_series_name_length CHECK (char_length(name) BETWEEN 1 AND 120)
);
CREATE INDEX IF NOT EXISTS event_series_organization_idx ON public.event_series (organization_id);
ALTER TABLE public.event_series ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.event_series FROM anon, authenticated;
GRANT ALL ON TABLE public.event_series TO service_role;

DROP TRIGGER IF EXISTS set_updated_at ON public.event_series;
CREATE TRIGGER set_updated_at BEFORE UPDATE ON public.event_series
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

ALTER TABLE public.events
  ADD COLUMN IF NOT EXISTS series_id uuid REFERENCES public.event_series(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS events_series_idx ON public.events (series_id) WHERE series_id IS NOT NULL;

-- Seria i wydarzenie z tej samej organizacji.
CREATE OR REPLACE FUNCTION public.events_series_same_org()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  IF NEW.series_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.event_series s
    WHERE s.id = NEW.series_id AND s.organization_id = NEW.organization_id
  ) THEN
    RAISE EXCEPTION 'series belongs to another organization' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS events_series_same_org ON public.events;
CREATE TRIGGER events_series_same_org
  BEFORE INSERT OR UPDATE OF series_id, organization_id ON public.events
  FOR EACH ROW EXECUTE FUNCTION public.events_series_same_org();

-- ---------------------------------------------------------------------------
-- Kopia wydarzenia jako kolejna edycja.
-- p_options (jsonb, brak klucza = false):
--   tickets    — typy biletów (bez sprzedaży), okna sprzedaży przesunięte
--   content    — sekcje strony, treści, ustawienia galerii (bez publikacji)
--   agenda     — prelegenci i sesje (z przypisaniami), godziny przesunięte
--   partners   — partnerzy (bez dostępów, materiałów, leadów i zgłoszeń stoiska)
--   logistics  — katalog wyposażenia i ustawienia logistyki stoisk (daty przesunięte)
--   access     — posiłki i dodatkowe wejścia (nowe linki obsługi)
--   engagement — questy (questy stoisk tylko z partnerami) i nagrody
--   messages   — szablony maili
-- Zwraca id nowego wydarzenia. Błąd = wyjątek, nic nie zostaje zapisane.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.clone_event_edition(
  p_source_id   uuid,
  p_name        text,
  p_slug        text,
  p_starts_at   timestamptz,
  p_ends_at     timestamptz,
  p_series_name text,
  p_options     jsonb DEFAULT '{}'::jsonb
)
RETURNS uuid
LANGUAGE plpgsql
VOLATILE
SET search_path = ''
AS $$
DECLARE
  src       public.events%ROWTYPE;
  v_series  uuid;
  v_new     uuid;
  v_offset  interval;
  v_days    integer;
  opt       jsonb := coalesce(p_options, '{}'::jsonb);
BEGIN
  SELECT * INTO src FROM public.events WHERE id = p_source_id AND deleted_at IS NULL FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'source event not found' USING ERRCODE = 'P0002';
  END IF;
  IF p_ends_at <= p_starts_at THEN
    RAISE EXCEPTION 'ends_at must be after starts_at' USING ERRCODE = '22023';
  END IF;

  v_offset := p_starts_at - src.starts_at;
  v_days := round(extract(epoch FROM v_offset) / 86400.0)::integer;

  -- Seria: istniejąca albo nowa (wtedy obecne wydarzenie staje się jej pierwszą edycją).
  v_series := src.series_id;
  IF v_series IS NULL THEN
    INSERT INTO public.event_series (organization_id, name)
    VALUES (src.organization_id, left(coalesce(nullif(btrim(p_series_name), ''), src.name), 120))
    RETURNING id INTO v_series;
    UPDATE public.events SET series_id = v_series WHERE id = src.id;
  END IF;

  INSERT INTO public.events (
    organization_id, name, slug, starts_at, ends_at, timezone, status, logo_url, primary_color,
    location, registration_open, room_names, requires_approval, banner_url, interest_options,
    event_type, gamification_enabled, lottery_points_per_ticket, badge_bg_url, series_id
  ) VALUES (
    src.organization_id, p_name, p_slug, p_starts_at, p_ends_at, src.timezone, 'draft', src.logo_url,
    src.primary_color, src.location, true, src.room_names, src.requires_approval, src.banner_url,
    src.interest_options, src.event_type, src.gamification_enabled, src.lottery_points_per_ticket,
    src.badge_bg_url, v_series
  )
  RETURNING id INTO v_new;

  IF (opt->>'tickets')::boolean IS TRUE THEN
    INSERT INTO public.ticket_types (event_id, name, description, price, currency, quantity_total,
                                     quantity_sold, sales_start, sales_end, position, enabled)
    SELECT v_new, name, description, price, currency, quantity_total, 0,
           sales_start + v_offset, sales_end + v_offset, position, enabled
    FROM public.ticket_types WHERE event_id = src.id;
  END IF;

  IF (opt->>'content')::boolean IS TRUE THEN
    INSERT INTO public.event_content_sections (event_id, title, body, image_url, position)
    SELECT v_new, title, body, image_url, position
    FROM public.event_content_sections WHERE event_id = src.id;

    INSERT INTO public.event_sections (event_id, type, position, enabled, content)
    SELECT v_new, type, position, enabled, content
    FROM public.event_sections WHERE event_id = src.id;

    INSERT INTO public.event_gallery_settings (event_id, enabled, watermark_enabled, info_text, published_at)
    SELECT v_new, enabled, watermark_enabled, info_text, NULL
    FROM public.event_gallery_settings WHERE event_id = src.id;
  END IF;

  IF (opt->>'agenda')::boolean IS TRUE THEN
    CREATE TEMP TABLE _speaker_map ON COMMIT DROP AS
      SELECT id AS old_id, gen_random_uuid() AS new_id FROM public.speakers WHERE event_id = src.id;
    INSERT INTO public.speakers (id, event_id, first_name, last_name, bio, photo_url, company)
    SELECT m.new_id, v_new, s.first_name, s.last_name, s.bio, s.photo_url, s.company
    FROM public.speakers s JOIN _speaker_map m ON m.old_id = s.id;

    CREATE TEMP TABLE _session_map ON COMMIT DROP AS
      SELECT id AS old_id, gen_random_uuid() AS new_id FROM public.sessions WHERE event_id = src.id;
    INSERT INTO public.sessions (id, event_id, title, description, track, room, starts_at, ends_at)
    SELECT m.new_id, v_new, s.title, s.description, s.track, s.room, s.starts_at + v_offset, s.ends_at + v_offset
    FROM public.sessions s JOIN _session_map m ON m.old_id = s.id;

    INSERT INTO public.session_speakers (session_id, speaker_id, role, position)
    SELECT sm.new_id, spm.new_id, ss.role, ss.position
    FROM public.session_speakers ss
    JOIN _session_map sm ON sm.old_id = ss.session_id
    JOIN _speaker_map spm ON spm.old_id = ss.speaker_id;
  END IF;

  IF (opt->>'partners')::boolean IS TRUE THEN
    CREATE TEMP TABLE _partner_map ON COMMIT DROP AS
      SELECT id AS old_id, gen_random_uuid() AS new_id FROM public.partners WHERE event_id = src.id;
    INSERT INTO public.partners (id, event_id, name, logo_url, description, tier, booth_location,
                                 website_url, offer, social_links)
    SELECT m.new_id, v_new, p.name, p.logo_url, p.description, p.tier, p.booth_location,
           p.website_url, p.offer, p.social_links
    FROM public.partners p JOIN _partner_map m ON m.old_id = p.id;
  END IF;

  IF (opt->>'logistics')::boolean IS TRUE THEN
    INSERT INTO public.booth_catalog_items (event_id, name, unit, description, active, sort_order, included_by_tier)
    SELECT v_new, name, unit, description, active, sort_order, included_by_tier
    FROM public.booth_catalog_items WHERE event_id = src.id;

    INSERT INTO public.booth_logistics_settings (event_id, request_deadline, catalog_seeded, setup_windows,
                                                 teardown_windows, slot_step_minutes, require_vehicle_plate)
    SELECT v_new, request_deadline + v_offset, true,
           coalesce((SELECT jsonb_agg(w || jsonb_build_object('date', to_char((w->>'date')::date + v_days, 'YYYY-MM-DD')))
                     FROM jsonb_array_elements(setup_windows) w), '[]'::jsonb),
           coalesce((SELECT jsonb_agg(w || jsonb_build_object('date', to_char((w->>'date')::date + v_days, 'YYYY-MM-DD')))
                     FROM jsonb_array_elements(teardown_windows) w), '[]'::jsonb),
           slot_step_minutes, require_vehicle_plate
    FROM public.booth_logistics_settings WHERE event_id = src.id;
  END IF;

  IF (opt->>'access')::boolean IS TRUE THEN
    INSERT INTO public.event_meals (event_id, name)
    SELECT v_new, name FROM public.event_meals WHERE event_id = src.id ORDER BY created_at;
    INSERT INTO public.event_access_levels (event_id, name, capacity)
    SELECT v_new, name, capacity FROM public.event_access_levels WHERE event_id = src.id ORDER BY created_at;
  END IF;

  IF (opt->>'engagement')::boolean IS TRUE THEN
    -- Questy stoisk mają sens tylko z partnerami nowej edycji.
    IF (opt->>'partners')::boolean IS TRUE THEN
      INSERT INTO public.quests (event_id, partner_id, title, description, type, points_value, icon,
                                 is_active, config, target_value)
      SELECT v_new, pm.new_id, q.title, q.description, q.type, q.points_value, q.icon, q.is_active,
             q.config, q.target_value
      FROM public.quests q LEFT JOIN _partner_map pm ON pm.old_id = q.partner_id
      WHERE q.event_id = src.id AND (q.partner_id IS NULL OR pm.new_id IS NOT NULL);
    ELSE
      INSERT INTO public.quests (event_id, partner_id, title, description, type, points_value, icon,
                                 is_active, config, target_value)
      SELECT v_new, NULL, title, description, type, points_value, icon, is_active, config, target_value
      FROM public.quests WHERE event_id = src.id AND partner_id IS NULL;
    END IF;

    INSERT INTO public.rewards (event_id, name, description, points_required, stock, image_url, badge_label)
    SELECT v_new, name, description, points_required, stock, image_url, badge_label
    FROM public.rewards WHERE event_id = src.id;
  END IF;

  IF (opt->>'messages')::boolean IS TRUE THEN
    INSERT INTO public.event_message_templates (event_id, template_type, subject, body, body_mode,
                                                body_heading, body_main, body_footer)
    SELECT v_new, template_type, subject, body, body_mode, body_heading, body_main, body_footer
    FROM public.event_message_templates WHERE event_id = src.id;
  END IF;

  RETURN v_new;
END;
$$;

REVOKE ALL ON FUNCTION public.clone_event_edition(uuid, text, text, timestamptz, timestamptz, text, jsonb)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.clone_event_edition(uuid, text, text, timestamptz, timestamptz, text, jsonb)
  TO service_role;

NOTIFY pgrst, 'reload schema';
