-- Indeksy pod dostępność biletów, rezerwację, kody rabatowe i klucze obce do uczestników.
-- Tylko CREATE INDEX IF NOT EXISTS: bez zmian danych i funkcji, można uruchomić ponownie.
-- Zastosować w Supabase (SQL Editor), najlepiej poza sprzedażą biletów i trwającym wydarzeniem.
-- Zwykły CREATE INDEX (nie CONCURRENTLY), bo SQL Editor wykonuje skrypt w jednej transakcji.
-- Budowa trwa chwilę (małe tabele), ale każda tabela jest zablokowana do zapisu aż do końca
-- skryptu, dlatego:
--   * lock_timeout: jeśli jakaś tabela jest zajęta przez długą transakcję, skrypt przerywa się
--     po kilku sekundach i wycofuje w całości (bez połowicznych indeksów) — wystarczy powtórzyć;
--   * tabele zakupu (orders, order_items, tickets) idą na końcu, żeby były zablokowane najkrócej.

SET lock_timeout = '5s';

-- 1. Klucze obce do attendees bez indeksu: usunięcie uczestnika (ON DELETE CASCADE / SET NULL)
--    skanowało całe tabele. Istniejące indeksy zaczynają się od event_id albo innej kolumny.
CREATE INDEX IF NOT EXISTS email_outbox_attendee_id_idx
  ON public.email_outbox (attendee_id);
CREATE INDEX IF NOT EXISTS match_suggestions_attendee_id_idx
  ON public.match_suggestions (attendee_id);
CREATE INDEX IF NOT EXISTS match_suggestions_suggested_attendee_id_idx
  ON public.match_suggestions (suggested_attendee_id);
CREATE INDEX IF NOT EXISTS contact_requests_requester_id_idx
  ON public.contact_requests (requester_id);
CREATE INDEX IF NOT EXISTS contact_requests_recipient_id_idx
  ON public.contact_requests (recipient_id);
CREATE INDEX IF NOT EXISTS partner_question_answers_attendee_id_idx
  ON public.partner_question_answers (attendee_id);
CREATE INDEX IF NOT EXISTS event_photo_reports_attendee_id_idx
  ON public.event_photo_reports (attendee_id);
CREATE INDEX IF NOT EXISTS meal_redemptions_attendee_id_idx
  ON public.meal_redemptions (attendee_id);

-- Wyłączanie kodów przy usuwaniu typu biletu (trigger) i klucz obcy discount_codes → ticket_types.
CREATE INDEX IF NOT EXISTS discount_codes_ticket_type_id_idx
  ON public.discount_codes (ticket_type_id);

-- 2. Limit uczestników planu: trigger przy każdej rejestracji liczy aktywnych uczestników
--    wydarzenia pod blokadą doradczą (status <> 'rejected' AND id <> NEW.id); ten sam warunek
--    w entitlements i panelu platformy. INCLUDE (id) pozwala policzyć to z samego indeksu.
--    Zmiana punktów nie dotyka event_id, status ani id, więc nadal jest aktualizacją HOT.
CREATE INDEX IF NOT EXISTS attendees_event_not_rejected_idx
  ON public.attendees (event_id) INCLUDE (id) WHERE status <> 'rejected';

-- 3. Zakup biletów.
-- Dostępność (get_ticket_types_with_availability, przy każdym wejściu na stronę z biletami)
-- i rezerwacja (try_reserve_ticket_quantity, confirm_paid_order — pod blokadą FOR UPDATE na
-- typie biletu) sumują order_items po ticket_type_id; INCLUDE bierze order_id i quantity
-- z indeksu. Obsługuje też klucz obcy przy usuwaniu typu biletu i licznik w deleteTicketType.
CREATE INDEX IF NOT EXISTS order_items_ticket_type_id_idx
  ON public.order_items (ticket_type_id) INCLUDE (order_id, quantity);

-- Status i data zamówienia prosto z indeksu przy łączeniu pozycji z zamówieniem. Bez niego
-- planner przy sumie opłaconych biletów czytał całą tabelę orders (wszystkich wydarzeń
-- platformy) przy każdym wejściu na stronę z biletami; z nim sprawdza tylko zamówienia
-- danego typu biletu (index-only). Klucz (id) dubluje PK, ale PK nie ma INCLUDE.
CREATE INDEX IF NOT EXISTS orders_id_status_created_idx
  ON public.orders (id) INCLUDE (status, created_at);

-- Oczekujące zamówienia (status 'pending') są nieliczne, więc indeksy częściowe.
-- Wygasłe i aktywne rezerwacje w dostępności / rezerwacji (planner wychodzi od zamówień
-- i dochodzi do pozycji przez order_items_order_id_idx) oraz cron cancel-pending-orders.
CREATE INDEX IF NOT EXISTS orders_pending_created_idx
  ON public.orders (created_at) WHERE status = 'pending';

-- Limit planu przy każdym zakupie: liczba oczekujących zamówień wydarzenia (entitlements).
CREATE INDEX IF NOT EXISTS orders_event_pending_idx
  ON public.orders (event_id, created_at) WHERE status = 'pending';

-- Limit użyć kodu rabatowego: oczekujące zamówienia z kodem, liczone pod blokadą FOR UPDATE
-- na kodzie (create_pending_order_with_discount, try_use_discount_code, checkout). Bez warunku
-- na status, żeby obsłużył też ON DELETE SET NULL przy usuwaniu kodu (warunek discount_code_id
-- = X wynika z IS NOT NULL, więc indeks częściowy po NOT NULL wystarcza).
CREATE INDEX IF NOT EXISTS orders_discount_code_idx
  ON public.orders (discount_code_id, status, created_at) WHERE discount_code_id IS NOT NULL;

-- Anulowane bilety w opłaconych zamówieniach (dostępność: status w indeksie, bez czytania
-- wszystkich biletów typu) i ON DELETE RESTRICT z ticket_types (pierwsza kolumna).
CREATE INDEX IF NOT EXISTS tickets_ticket_type_status_idx
  ON public.tickets (ticket_type_id, status);

-- Zwalnianie biletów odrzuconego / usuniętego uczestnika (release_*_attendee_tickets,
-- pod FOR UPDATE) i ON DELETE SET NULL z attendees. Dziś skanuje wszystkie bilety wydarzenia.
CREATE INDEX IF NOT EXISTS tickets_attendee_id_idx
  ON public.tickets (attendee_id);

RESET lock_timeout;
