-- Własna strona wydarzenia i profil przygotowań (kreator scenariuszy).
--
-- external_site_url — adres strony wydarzenia prowadzonej przez organizatora poza Eventro
--   (np. https://fundacja.pl/forum). Strona w Eventro działa dalej (panel uczestnika, agenda),
--   a linki „Oficjalna strona wydarzenia” prowadzą na ten adres. NULL — strona w Eventro.
-- setup_profile — odpowiedzi z kreatora (jak organizator prowadzi wydarzenie: bilety, program,
--   partnerzy, grywalizacja…), z których powstaje plan przygotowań krok po kroku. {} — brak.

alter table public.events
  add column external_site_url text
    check (external_site_url is null or (external_site_url ~ '^https?://[^\s]+$' and char_length(external_site_url) <= 500)),
  add column setup_profile jsonb not null default '{}'::jsonb
    check (jsonb_typeof(setup_profile) = 'object');
