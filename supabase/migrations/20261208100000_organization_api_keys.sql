-- Klucze API organizatora (funkcja planu api). Idempotentna, kończy się NOTIFY pgrst.
--
-- Klucz pokazujemy organizatorowi raz, przy utworzeniu. W bazie zostaje tylko skrót SHA-256
-- (key_hash) i początek klucza do rozpoznania na liście (key_prefix). Uprawnienie do zapisu
-- (dodawanie uczestników) jest osobną flagą klucza. Unieważniony klucz (revoked_at) nie działa.
-- RLS deny-all: zapis i odczyt tylko service_role (akcje panelu i trasy /api/v1).

CREATE TABLE IF NOT EXISTS public.organization_api_keys (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid        NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  name            text        NOT NULL,
  key_prefix      text        NOT NULL,
  key_hash        text        NOT NULL,
  can_write       boolean     NOT NULL DEFAULT false,
  created_by      uuid        REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at      timestamptz NOT NULL DEFAULT now(),
  last_used_at    timestamptz,
  revoked_at      timestamptz,
  CONSTRAINT organization_api_keys_name_length CHECK (char_length(name) BETWEEN 1 AND 80),
  CONSTRAINT organization_api_keys_hash_format CHECK (key_hash ~ '^[0-9a-f]{64}$')
);
CREATE UNIQUE INDEX IF NOT EXISTS organization_api_keys_hash_key ON public.organization_api_keys (key_hash);
CREATE INDEX IF NOT EXISTS organization_api_keys_org_idx ON public.organization_api_keys (organization_id);
ALTER TABLE public.organization_api_keys ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.organization_api_keys FROM anon, authenticated;
GRANT ALL ON TABLE public.organization_api_keys TO service_role;

NOTIFY pgrst, 'reload schema';
