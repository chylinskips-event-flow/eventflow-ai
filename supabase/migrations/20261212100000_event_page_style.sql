-- Styl strony wydarzenia (Branding → Styl strony): krój nagłówków, kształt przycisków, styl kart,
-- wariant nagłówka strony, wyróżnione słowo w nazwie i znaczek nad tytułem.
-- Treść walidowana w aplikacji (src/lib/event-page-style.ts); puste = dotychczasowy wygląd.
-- Idempotentna, kończy się NOTIFY pgrst.

ALTER TABLE public.events
  ADD COLUMN IF NOT EXISTS page_style jsonb NOT NULL DEFAULT '{}'::jsonb;

NOTIFY pgrst, 'reload schema';
