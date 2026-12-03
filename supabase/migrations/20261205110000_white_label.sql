-- White-label: organizacja może ukryć oznaczenia Eventro przed uczestnikami i partnerami
-- (tytuły stron wydarzenia, panel partnera, link fotografa, stopka i nadawca maili).
-- Działa tylko z funkcją white_label w pakiecie (src/lib/platform-branding.ts). Idempotentna.

ALTER TABLE public.organizations
  ADD COLUMN IF NOT EXISTS hide_platform_branding boolean NOT NULL DEFAULT false;

NOTIFY pgrst, 'reload schema';
