-- Usunięte wydarzenia zwalniają swój adres (slug), żeby tę samą nazwę i adres można było
-- użyć w nowym wydarzeniu. Od tej wersji robi to akcja usuwania; tu porządkujemy wydarzenia
-- usunięte wcześniej: adres z dopiskiem -usuniete-<początek id> i usunięcie ich dawnych adresów
-- z historii przekierowań.

update public.events
set slug = regexp_replace(left(slug, 63 - 18), '-+$', '') || '-usuniete-' || left(replace(id::text, '-', ''), 8)
where deleted_at is not null
  and slug !~ '-usuniete-[0-9a-f]{8}$';

delete from public.event_slug_history h
using public.events e
where h.event_id = e.id and e.deleted_at is not null;
