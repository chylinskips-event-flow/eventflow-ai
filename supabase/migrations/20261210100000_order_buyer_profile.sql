-- Dane profilu podane przy zakupie biletu (firma, stanowisko, branża, zainteresowania, cel),
-- gdy organizator ustawił je jako obowiązkowe. Po opłaceniu trafiają do uczestnika.
-- Idempotentna, kończy się NOTIFY pgrst.

ALTER TABLE public.orders
  ADD COLUMN IF NOT EXISTS buyer_profile jsonb;

NOTIFY pgrst, 'reload schema';
