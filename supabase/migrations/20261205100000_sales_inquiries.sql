-- Zapytania ze strony /kontakt (np. pakiet Enterprise). Idempotentna.
-- RLS deny-all: zapis przez server action (service_role), odczyt w panelu operatora.
-- ip_hash: skrót SHA-256 adresu IP (bez samego adresu) — tylko do limitu zgłoszeń na godzinę.

CREATE TABLE IF NOT EXISTS public.sales_inquiries (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  plan_key        text,
  name            text NOT NULL,
  email           text NOT NULL,
  company         text NOT NULL,
  phone           text,
  attendees       text,
  events_per_year text,
  needs           text[] NOT NULL DEFAULT '{}',
  message         text,
  user_id         uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  organization_id uuid REFERENCES public.organizations(id) ON DELETE SET NULL,
  ip_hash         text,
  status          text NOT NULL DEFAULT 'new' CHECK (status IN ('new', 'contacted', 'closed')),
  handled_by      uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  handled_at      timestamptz,
  created_at      timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS sales_inquiries_created_at_idx ON public.sales_inquiries (created_at DESC);
CREATE INDEX IF NOT EXISTS sales_inquiries_ip_hash_idx ON public.sales_inquiries (ip_hash, created_at DESC);

ALTER TABLE public.sales_inquiries ENABLE ROW LEVEL SECURITY;

NOTIFY pgrst, 'reload schema';
