-- Przypomnienia o kontaktach z networkingu: każda strona kontaktu oznacza osobno, że się
-- odezwała (jak prywatne notatki requester_note / recipient_note). NULL = jeszcze nie.
-- Idempotentna. Bez zmian w istniejących danych (nowe kolumny puste = wszystko „do odezwania się”).
-- Dostęp jak do reszty contact_requests: wyłącznie service_role (RLS bez polityk).

ALTER TABLE public.contact_requests
  ADD COLUMN IF NOT EXISTS requester_followed_up_at timestamptz,
  ADD COLUMN IF NOT EXISTS recipient_followed_up_at timestamptz;

NOTIFY pgrst, 'reload schema';
