-- Etapy przygotowań z „premierą”: program (agenda i prelegenci) oraz partnerzy mogą być ukryci
-- przed uczestnikami i publicznością, dopóki organizator nie zamknie etapu (event-stages.ts).
-- Istniejące wydarzenia: widoczne jak dotąd (DEFAULT false). Nowe wydarzenia zaczynają z ukrytym
-- programem i partnerami (ustawia to akcja „Nowy event”, nie domyślna wartość kolumny).

ALTER TABLE public.events
  ADD COLUMN IF NOT EXISTS program_hidden boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS program_released_at timestamptz,
  ADD COLUMN IF NOT EXISTS partners_hidden boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS partners_released_at timestamptz;

COMMENT ON COLUMN public.events.program_hidden IS 'Agenda i prelegenci ukryci przed uczestnikami do zamknięcia etapu „Program”.';
COMMENT ON COLUMN public.events.partners_hidden IS 'Partnerzy ukryci przed uczestnikami do zamknięcia etapu „Partnerzy i atrakcje”.';

NOTIFY pgrst, 'reload schema';
