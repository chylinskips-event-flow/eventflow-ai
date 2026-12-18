-- Prośby o fakturę za bilety. Eventro NIE wystawia faktur: zbiera dane nabywcy w kasie
-- (orders.invoice_data, jsonb {v:1, type, name, nip, street, postal_code, city, country, email,
-- requested_at} — kolumna istnieje od 20260929130000), informuje organizatora mailem po płatności,
-- a organizator wystawia fakturę w swoim programie i oznacza ją w panelu jako wystawioną.
--
-- 1. orders.invoice_issued_at / invoice_issued_by — kto i kiedy oznaczył fakturę jako wystawioną
--    (zapis tylko z akcji serwera po getOwnEvent, rola co najmniej organizator).
-- 2. Indeks częściowy: zamówienia wydarzenia z prośbą o fakturę (lista „Do zafakturowania”, eksport CSV).
-- 3. email_outbox.kind: nowy rodzaj 'order_invoice_request' (mail do organizatora; payload
--    {orderId, origin}, attendee_id NULL). Stały identyfikator wiersza na zamówienie (aplikacja)
--    — ponowiony webhook nie doda drugiego wiersza.
--
-- Bez nowych funkcji. Idempotentna. Kod działa bez tej migracji: kasa zapisuje invoice_data,
-- mail do organizatora idzie po odpowiedzi bez zapisu w kolejce (CHECK odrzuca nowy rodzaj),
-- tylko oznaczenie „Faktura wystawiona” zwraca komunikat o potrzebie aktualizacji bazy.

SET lock_timeout = '5s';

-- ── 1. Oznaczenie wystawionej faktury ──────────────────────────────────────
ALTER TABLE public.orders ADD COLUMN IF NOT EXISTS invoice_issued_at timestamptz;
ALTER TABLE public.orders
  ADD COLUMN IF NOT EXISTS invoice_issued_by uuid REFERENCES auth.users (id) ON DELETE SET NULL;

-- ── 2. Zamówienia z prośbą o fakturę ───────────────────────────────────────
CREATE INDEX IF NOT EXISTS orders_event_invoice_idx
  ON public.orders (event_id, created_at DESC)
  WHERE invoice_data IS NOT NULL;

-- ── 3. Nowy rodzaj maila w kolejce ─────────────────────────────────────────
DO $$
BEGIN
  IF pg_catalog.to_regclass('public.email_outbox') IS NOT NULL THEN
    ALTER TABLE public.email_outbox DROP CONSTRAINT IF EXISTS email_outbox_kind_check;
    ALTER TABLE public.email_outbox ADD CONSTRAINT email_outbox_kind_check
      CHECK (kind IN ('attendee_confirmation', 'attendee_pending', 'attendee_rejected', 'order_invoice_request'));
  END IF;
END;
$$;

-- Uprawnienia bez zmian: orders (RLS bez polityk) i email_outbox (REVOKE w 20261227100000) czyta
-- i zapisuje tylko service_role (akcje serwera). Nowe kolumny dziedziczą uprawnienia tabeli.

RESET lock_timeout;
NOTIFY pgrst, 'reload schema';
