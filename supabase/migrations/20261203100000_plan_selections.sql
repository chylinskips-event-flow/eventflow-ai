-- Wybór pakietu przez organizatora na czas testów (bez płatności).
-- Idempotentna. RLS deny-all: zapis i odczyt wyłącznie przez service_role (server actions,
-- src/lib/entitlements.ts).
--
-- Działa tylko przy wyłączonym billingu (BILLING_ENABLED != "true"): organizacja z wpisem
-- dostaje funkcje i limity wybranego pakietu (src/lib/entitlements-core.ts,
-- computeSelectionEntitlements), bez prowizji od biletów. Organizacja bez wpisu zostaje przy
-- pełnym dostępie pilotażu. Po włączeniu billingu (Stripe) tabela jest ignorowana.
--
-- Druga warstwa limitów w bazie (triggery z 20261124140000) jej nie czyta — przy pilotażu
-- billing_settings.enforce_plan_limits = false, więc wybór egzekwują server actions.

CREATE TABLE IF NOT EXISTS public.plan_selections (
  organization_id uuid PRIMARY KEY REFERENCES public.organizations(id) ON DELETE CASCADE,
  plan_key        text NOT NULL REFERENCES public.plans(key),
  selected_by     uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.plan_selections ENABLE ROW LEVEL SECURITY;

DROP TRIGGER IF EXISTS set_updated_at ON public.plan_selections;
CREATE TRIGGER set_updated_at BEFORE UPDATE ON public.plan_selections
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

NOTIFY pgrst, 'reload schema';
