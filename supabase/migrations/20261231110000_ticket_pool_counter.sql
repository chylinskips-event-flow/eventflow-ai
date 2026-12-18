-- Pula biletów: jeden licznik do pilnowania limitu i do wyświetlania, kontrola spójności licznika,
-- atomowe wygaszanie porzuconych zamówień.
--
-- Licznik ticket_types.quantity_sold (pilnowany przez try_reserve_ticket_quantity pod blokadą wiersza)
-- obejmuje: pozycje zamówień 'pending' (także wygasłych, dopóki nie zostaną anulowane) i 'paid',
-- minus anulowane bilety w zamówieniach 'paid' (usunięty uczestnik). Nie obejmuje zamówień
-- 'paid_overbooked', 'failed', 'cancelled' ani 'refunded' (miejsca oddane do puli albo nigdy niezajęte).
-- Tak liczy ticket_pool_recount — to wzorzec, do którego korygujemy licznik.
--
-- 1. ticket_types.last_reserved_at — znacznik ostatniej rezerwacji (osłona korekty w dół: rezerwacja
--    jest robiona przed zapisaniem zamówienia, więc tuż po niej licznik jest „za wysoki” względem danych).
-- 2. ticket_pool_recount(uuid) — przeliczenie licznika z zamówień i biletów.
-- 3. try_reserve_ticket_quantity — definicja z 20260929210000 bez zmian, poza last_reserved_at = now().
-- 4. Wyzwalacz: włączenie limitu w typie bez limitu (NULL → N) przelicza licznik. Dla typu bez limitu
--    kasa nie rezerwuje puli, więc licznik nie odpowiadał sprzedaży i po ustawieniu limitu N kasa
--    sprzedawała N kolejnych biletów niezależnie od już sprzedanych (nadsprzedaż).
-- 5. reconcile_ticket_pools(p_event_id, p_fix) — raport i korekta dryfu licznika (cron 03:00).
--    W górę zawsze (zaniżony licznik = ryzyko nadsprzedaży), w dół tylko bez rezerwacji w ostatnich
--    5 minutach. Wiersze zajęte przez trwające rezerwacje są pomijane (SKIP LOCKED), więc korekta
--    nigdy nie czeka na blokadę i nie tworzy zakleszczeń.
-- 6. ticket_pool_events_to_reconcile() — wydarzenia z typami z limitem, które się jeszcze nie skończyły.
-- 7. expire_pending_orders(p_limit) — atomowe anulowanie porzuconych zamówień (pending, starsze niż
--    20 min, p24_session_id LIKE 'p24_%' — jak dotychczasowy cron) i zwolnienie ich miejsc w jednej
--    transakcji. Blokady: najpierw zamówienia, potem typy biletów w stałej kolejności (jak confirm_paid_order).
-- 7a. cancel_pending_order_release(p_order_id, p_p24_order_id) — płatność nieudana (webhook P24):
--    anulowanie oczekującego zamówienia i zwolnienie jego miejsc w jednej transakcji (bez okna dla korekty).
-- 7b. mark_paid_order_overbooked(p_order_id) — opłacone zamówienie bez biletu (adres już zarejestrowany):
--    'paid' → 'paid_overbooked' i zwolnienie miejsc w jednej transakcji.
-- 8. get_public_ticket_availability(p_event_id) — typy biletów z effective_sold = quantity_sold minus
--    wygasłe rezerwacje, czyli dokładnie warunek z try_reserve_ticket_quantity (NULL dla typów bez limitu).
--    Koszt zależy od liczby oczekujących zamówień, a nie od liczby sprzedanych biletów.
-- 9. Uprawnienia: try_reserve_ticket_quantity, unreserve_ticket_quantity i
--    get_ticket_types_with_availability tylko dla service_role (dotąd wykonywalne przez anon z kluczem
--    publicznym — np. zmniejszenie licznika = nadsprzedaż). Aplikacja woła je wyłącznie z serwera.
-- 10. Jednorazowa korekta liczników aktywnych wydarzeń (ta sama reguła co w cronie).
--
-- Idempotentna. Aplikacja działa bez tej migracji (stare RPC i dotychczasowa pętla w cronie).

SET lock_timeout = '5s';

-- ── 1. Znacznik ostatniej rezerwacji ───────────────────────────────────────
ALTER TABLE public.ticket_types ADD COLUMN IF NOT EXISTS last_reserved_at timestamptz;

-- ── 2. Przeliczenie licznika z danych źródłowych ───────────────────────────
CREATE OR REPLACE FUNCTION public.ticket_pool_recount(p_ticket_type_id uuid)
RETURNS int
LANGUAGE sql
STABLE
SET search_path = ''
AS $$
  SELECT GREATEST(0,
    COALESCE((
      SELECT SUM(oi.quantity)
        FROM public.order_items oi
        JOIN public.orders o ON o.id = oi.order_id
       WHERE oi.ticket_type_id = p_ticket_type_id
         AND o.status IN ('pending', 'paid')
    ), 0)
    - COALESCE((
      SELECT COUNT(*)
        FROM public.tickets t
        JOIN public.orders o ON o.id = t.order_id
       WHERE t.ticket_type_id = p_ticket_type_id
         AND t.status = 'cancelled'
         AND o.status = 'paid'
    ), 0)
  )::int;
$$;

REVOKE ALL ON FUNCTION public.ticket_pool_recount(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.ticket_pool_recount(uuid) TO service_role;

-- ── 3. Rezerwacja z last_reserved_at ───────────────────────────────────────
-- Kopia definicji z 20260929210000_tickets_lazy_expiry.sql; jedyna zmiana: last_reserved_at = now().
CREATE OR REPLACE FUNCTION public.try_reserve_ticket_quantity(
  p_ticket_type_id uuid,
  p_quantity       int
) RETURNS boolean
LANGUAGE plpgsql AS $$
DECLARE
  v_total           int;
  v_sold            int;
  v_expired_reserved int;
BEGIN
  -- Lock this ticket type row; concurrent calls for the same type serialise here
  SELECT quantity_total, quantity_sold
  INTO   v_total, v_sold
  FROM   public.ticket_types
  WHERE  id = p_ticket_type_id
    AND  enabled = true
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN false;
  END IF;

  -- Unlimited pool — always allow
  IF v_total IS NULL THEN
    UPDATE public.ticket_types
       SET quantity_sold = quantity_sold + p_quantity,
           updated_at    = now(),
           last_reserved_at = now()
     WHERE id = p_ticket_type_id;
    RETURN true;
  END IF;

  -- Count quantity held by expired pending orders (> 20 min old, still 'pending')
  -- These no longer count against available capacity.
  SELECT COALESCE(SUM(oi.quantity), 0)::int
  INTO   v_expired_reserved
  FROM   public.order_items oi
  JOIN   public.orders o ON o.id = oi.order_id
  WHERE  oi.ticket_type_id = p_ticket_type_id
    AND  o.status = 'pending'
    AND  o.created_at < NOW() - INTERVAL '20 minutes';

  -- effective_sold = all reserved/paid minus stale expired holds
  IF (v_sold - v_expired_reserved) + p_quantity > v_total THEN
    RETURN false;
  END IF;

  UPDATE public.ticket_types
     SET quantity_sold = quantity_sold + p_quantity,
         updated_at    = now(),
         last_reserved_at = now()
   WHERE id = p_ticket_type_id;

  RETURN true;
END;
$$;

-- ── 4. Włączenie limitu przelicza licznik ──────────────────────────────────
-- SECURITY DEFINER: przeliczenie musi widzieć wszystkie zamówienia niezależnie od tego, kto zmienia
-- limit (zaniżony licznik = nadsprzedaż). Wyzwalacz działa w transakcji zmiany, pod blokadą wiersza typu.
CREATE OR REPLACE FUNCTION public.ticket_types_recount_on_limit()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  NEW.quantity_sold := public.ticket_pool_recount(NEW.id);
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.ticket_types_recount_on_limit() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.ticket_types_recount_on_limit() TO service_role;

DROP TRIGGER IF EXISTS ticket_types_recount_on_limit ON public.ticket_types;
CREATE TRIGGER ticket_types_recount_on_limit
  BEFORE UPDATE OF quantity_total ON public.ticket_types
  FOR EACH ROW
  WHEN (OLD.quantity_total IS NULL AND NEW.quantity_total IS NOT NULL)
  EXECUTE FUNCTION public.ticket_types_recount_on_limit();

-- ── 5. Kontrola spójności licznika ─────────────────────────────────────────
-- Zwraca tylko typy z dryfem (stored ≠ recounted). p_fix = false: sam raport, bez blokad.
-- p_fix = true: typy blokowane po kolei według id (jak confirm_paid_order), zajęte pomijane.
-- Korekta w dół czeka 5 minut od ostatniej rezerwacji (albo ostatniej zmiany typu, gdy rezerwacji
-- jeszcze nie było): rezerwacja w toku podnosi licznik przed zapisaniem zamówienia.
CREATE OR REPLACE FUNCTION public.reconcile_ticket_pools(
  p_event_id uuid    DEFAULT NULL,
  p_fix      boolean DEFAULT true
)
RETURNS TABLE (ticket_type_id uuid, event_id uuid, stored int, recounted int, fixed boolean)
LANGUAGE plpgsql
SET search_path = ''
AS $$
DECLARE
  r         record;
  v_recount int;
BEGIN
  FOR r IN EXECUTE
    'SELECT tt.id, tt.event_id, tt.quantity_sold,
            COALESCE(tt.last_reserved_at, tt.updated_at) AS touched_at
       FROM public.ticket_types tt
      WHERE tt.quantity_total IS NOT NULL
        AND ($1 IS NULL OR tt.event_id = $1)
      ORDER BY tt.id'
    || CASE WHEN p_fix THEN ' FOR UPDATE OF tt SKIP LOCKED' ELSE '' END
    USING p_event_id
  LOOP
    v_recount := public.ticket_pool_recount(r.id);
    CONTINUE WHEN v_recount = r.quantity_sold;

    ticket_type_id := r.id;
    event_id       := r.event_id;
    stored         := r.quantity_sold;
    recounted      := v_recount;
    fixed          := p_fix AND (
                        v_recount > r.quantity_sold
                        OR r.touched_at IS NULL
                        OR r.touched_at < now() - INTERVAL '5 minutes'
                      );

    IF fixed THEN
      UPDATE public.ticket_types
         SET quantity_sold = v_recount,
             updated_at    = now()
       WHERE id = r.id;
    END IF;

    RETURN NEXT;
  END LOOP;
END;
$$;

REVOKE ALL ON FUNCTION public.reconcile_ticket_pools(uuid, boolean) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.reconcile_ticket_pools(uuid, boolean) TO service_role;

-- ── 6. Wydarzenia do kontroli ──────────────────────────────────────────────
-- Typy z limitem w wydarzeniach nieusuniętych, które się nie skończyły (albo skończyły w ostatniej dobie,
-- bo spóźnione płatności i zwolnienia miejsc jeszcze spływają).
CREATE OR REPLACE FUNCTION public.ticket_pool_events_to_reconcile()
RETURNS TABLE (event_id uuid)
LANGUAGE sql
STABLE
SET search_path = ''
AS $$
  SELECT DISTINCT tt.event_id
    FROM public.ticket_types tt
    JOIN public.events e ON e.id = tt.event_id
   WHERE tt.quantity_total IS NOT NULL
     AND e.deleted_at IS NULL
     AND (e.ends_at IS NULL OR e.ends_at > now() - INTERVAL '1 day')
   ORDER BY tt.event_id;
$$;

REVOKE ALL ON FUNCTION public.ticket_pool_events_to_reconcile() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.ticket_pool_events_to_reconcile() TO service_role;

-- ── 7. Atomowe wygaszanie porzuconych zamówień ─────────────────────────────
-- Zamówienia: pending, starsze niż 20 min, p24_session_id LIKE 'p24_%' (filtr dotychczasowego crona),
-- najstarsze pierwsze, najwyżej p_limit (1–5000); zamówienia zablokowane przez webhook są pomijane.
-- Miejsca wracają do puli dla każdej pozycji (jak unreserve_ticket_quantity w dotychczasowym cronie).
-- Zwraca jeden wiersz: liczbę anulowanych zamówień, zwolnionych miejsc i id typów biletów.
CREATE OR REPLACE FUNCTION public.expire_pending_orders(p_limit int DEFAULT 500)
RETURNS TABLE (cancelled_orders int, released_quantity int, ticket_type_ids uuid[])
LANGUAGE plpgsql
SET search_path = ''
AS $$
DECLARE
  v_orders uuid[];
BEGIN
  WITH picked AS (
    SELECT o.id
      FROM public.orders o
     WHERE o.status = 'pending'
       AND o.created_at < now() - INTERVAL '20 minutes'
       AND o.p24_session_id LIKE 'p24_%'
     ORDER BY o.created_at
     LIMIT GREATEST(1, LEAST(COALESCE(p_limit, 500), 5000))
     FOR UPDATE OF o SKIP LOCKED
  )
  SELECT array_agg(picked.id) INTO v_orders FROM picked;

  IF v_orders IS NULL THEN
    cancelled_orders  := 0;
    released_quantity := 0;
    ticket_type_ids   := ARRAY[]::uuid[];
    RETURN NEXT;
    RETURN;
  END IF;

  -- Typy biletów w stałej kolejności (jak confirm_paid_order i try_reserve_ticket_quantity).
  PERFORM 1
     FROM public.ticket_types tt
    WHERE tt.id IN (SELECT oi.ticket_type_id FROM public.order_items oi WHERE oi.order_id = ANY (v_orders))
    ORDER BY tt.id
      FOR UPDATE OF tt;

  UPDATE public.orders o
     SET status = 'cancelled'
   WHERE o.id = ANY (v_orders);

  WITH s AS (
    SELECT oi.ticket_type_id AS tt_id, SUM(oi.quantity)::int AS qty
      FROM public.order_items oi
     WHERE oi.order_id = ANY (v_orders)
     GROUP BY oi.ticket_type_id
  ), u AS (
    UPDATE public.ticket_types tt
       SET quantity_sold = GREATEST(0, tt.quantity_sold - s.qty),
           updated_at    = now()
      FROM s
     WHERE tt.id = s.tt_id
    RETURNING tt.id AS tt_id, s.qty
  )
  SELECT COALESCE(SUM(u.qty), 0)::int,
         COALESCE(array_agg(u.tt_id ORDER BY u.tt_id), ARRAY[]::uuid[])
    INTO released_quantity, ticket_type_ids
    FROM u;

  cancelled_orders := cardinality(v_orders);
  RETURN NEXT;
END;
$$;

REVOKE ALL ON FUNCTION public.expire_pending_orders(int) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.expire_pending_orders(int) TO service_role;

-- ── 7a. Płatność nieudana: anulowanie i zwolnienie miejsc w jednej transakcji ──
-- Webhook P24 robił to w osobnych wywołaniach (UPDATE zamówienia, potem unreserve_ticket_quantity
-- dla każdej pozycji). Nocna korekta między nimi obniżała licznik (zamówienie już 'cancelled'),
-- a zwolnienie obniżało go drugi raz — licznik za niski, kasa sprzedaje ponad pulę.
-- Blokady jak w expire_pending_orders: zamówienie, potem typy biletów po id.
-- Miejsca wracają dla każdej pozycji, także typów bez limitu (jak dotychczasowa pętla w webhooku).
-- p24_order_id: zapisywany jak dotąd (NULL = bez zmiany).
-- Zwraca liczbę zwolnionych miejsc albo -1, gdy zamówienia nie ma lub nie jest 'pending' (bez zmian).
CREATE OR REPLACE FUNCTION public.cancel_pending_order_release(
  p_order_id     uuid,
  p_p24_order_id text DEFAULT NULL
)
RETURNS int
LANGUAGE plpgsql
SET search_path = ''
AS $$
DECLARE
  v_status   text;
  v_released int;
BEGIN
  SELECT o.status
    INTO v_status
    FROM public.orders o
   WHERE o.id = p_order_id
     FOR UPDATE;

  IF NOT FOUND OR v_status <> 'pending' THEN
    RETURN -1;
  END IF;

  PERFORM 1
     FROM public.ticket_types tt
    WHERE tt.id IN (SELECT oi.ticket_type_id FROM public.order_items oi WHERE oi.order_id = p_order_id)
    ORDER BY tt.id
      FOR UPDATE OF tt;

  UPDATE public.orders o
     SET status       = 'cancelled',
         p24_order_id = COALESCE(p_p24_order_id, o.p24_order_id)
   WHERE o.id = p_order_id;

  WITH s AS (
    SELECT oi.ticket_type_id AS tt_id, SUM(oi.quantity)::int AS qty
      FROM public.order_items oi
     WHERE oi.order_id = p_order_id
     GROUP BY oi.ticket_type_id
  ), u AS (
    UPDATE public.ticket_types tt
       SET quantity_sold = GREATEST(0, tt.quantity_sold - s.qty),
           updated_at    = now()
      FROM s
     WHERE tt.id = s.tt_id
    RETURNING s.qty
  )
  SELECT COALESCE(SUM(u.qty), 0)::int INTO v_released FROM u;

  RETURN v_released;
END;
$$;

REVOKE ALL ON FUNCTION public.cancel_pending_order_release(uuid, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.cancel_pending_order_release(uuid, text) TO service_role;

-- ── 7b. Opłacone zamówienie bez biletu (adres już zarejestrowany) ─────────
-- Webhook po confirm_paid_order: żaden bilet nie powstał, bo kupujący zarejestrował się w międzyczasie.
-- Dawniej najpierw zwalniał miejsca, potem zmieniał status — gdy zmiana statusu zawiodła, zamówienie
-- zostawało 'paid' z pozycją i bez biletu: przeliczenie liczy je jako sprzedane, więc nocna korekta
-- co noc dokładała zwolnione miejsce z powrotem. Tu status i zwolnienie są jedną transakcją.
-- Tylko zamówienie 'paid' bez żadnego biletu; zwalnia wszystkie pozycje (zamówienie 'paid_overbooked'
-- nie zajmuje puli — tak liczy ticket_pool_recount). Blokady: zamówienie, potem typy biletów po id.
-- Zwraca liczbę zwolnionych miejsc albo -1 (zamówienia nie ma, nie jest 'paid' albo ma bilet — bez zmian).
CREATE OR REPLACE FUNCTION public.mark_paid_order_overbooked(p_order_id uuid)
RETURNS int
LANGUAGE plpgsql
SET search_path = ''
AS $$
DECLARE
  v_status   text;
  v_released int;
BEGIN
  SELECT o.status
    INTO v_status
    FROM public.orders o
   WHERE o.id = p_order_id
     FOR UPDATE;

  IF NOT FOUND OR v_status <> 'paid'
     OR EXISTS (SELECT 1 FROM public.tickets t WHERE t.order_id = p_order_id) THEN
    RETURN -1;
  END IF;

  PERFORM 1
     FROM public.ticket_types tt
    WHERE tt.id IN (SELECT oi.ticket_type_id FROM public.order_items oi WHERE oi.order_id = p_order_id)
    ORDER BY tt.id
      FOR UPDATE OF tt;

  UPDATE public.orders o
     SET status = 'paid_overbooked'
   WHERE o.id = p_order_id;

  WITH s AS (
    SELECT oi.ticket_type_id AS tt_id, SUM(oi.quantity)::int AS qty
      FROM public.order_items oi
     WHERE oi.order_id = p_order_id
     GROUP BY oi.ticket_type_id
  ), u AS (
    UPDATE public.ticket_types tt
       SET quantity_sold = GREATEST(0, tt.quantity_sold - s.qty),
           updated_at    = now()
      FROM s
     WHERE tt.id = s.tt_id
    RETURNING s.qty
  )
  SELECT COALESCE(SUM(u.qty), 0)::int INTO v_released FROM u;

  RETURN v_released;
END;
$$;

REVOKE ALL ON FUNCTION public.mark_paid_order_overbooked(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.mark_paid_order_overbooked(uuid) TO service_role;

-- ── 8. Dostępność do wyświetlenia ──────────────────────────────────────────
-- Wszystkie typy wydarzenia (także wyłączone — filtruje wywołujący), kolejność jak na stronie.
-- effective_sold: typ z limitem = quantity_sold − pozycje wygasłych rezerwacji (warunek z
-- try_reserve_ticket_quantity); typ bez limitu = NULL (licznik nie jest prowadzony).
CREATE OR REPLACE FUNCTION public.get_public_ticket_availability(p_event_id uuid)
RETURNS TABLE (
  id             uuid,
  event_id       uuid,
  name           text,
  description    text,
  price          int,
  currency       text,
  quantity_total int,
  quantity_sold  int,
  sales_start    timestamptz,
  sales_end      timestamptz,
  "position"     int,
  enabled        boolean,
  created_at     timestamptz,
  updated_at     timestamptz,
  effective_sold int
)
LANGUAGE sql
STABLE
SET search_path = ''
AS $$
  SELECT
    tt.id,
    tt.event_id,
    tt.name,
    tt.description,
    tt.price,
    tt.currency,
    tt.quantity_total,
    tt.quantity_sold,
    tt.sales_start,
    tt.sales_end,
    tt.position,
    tt.enabled,
    tt.created_at,
    tt.updated_at,
    CASE
      WHEN tt.quantity_total IS NULL THEN NULL
      ELSE GREATEST(0, tt.quantity_sold - COALESCE((
        SELECT SUM(oi.quantity)::int
          FROM public.orders o
          JOIN public.order_items oi ON oi.order_id = o.id
         WHERE oi.ticket_type_id = tt.id
           AND o.status = 'pending'
           AND o.created_at < now() - INTERVAL '20 minutes'
      ), 0))
    END AS effective_sold
  FROM public.ticket_types tt
  WHERE tt.event_id = p_event_id
  ORDER BY tt.position;
$$;

REVOKE ALL ON FUNCTION public.get_public_ticket_availability(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_public_ticket_availability(uuid) TO service_role;

-- ── 9. Funkcje puli tylko z serwera ────────────────────────────────────────
REVOKE ALL ON FUNCTION public.try_reserve_ticket_quantity(uuid, int) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.try_reserve_ticket_quantity(uuid, int) TO service_role;
REVOKE ALL ON FUNCTION public.unreserve_ticket_quantity(uuid, int) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.unreserve_ticket_quantity(uuid, int) TO service_role;
REVOKE ALL ON FUNCTION public.get_ticket_types_with_availability(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_ticket_types_with_availability(uuid) TO service_role;

-- ── 10. Jednorazowa korekta liczników ──────────────────────────────────────
-- Ta sama reguła co w cronie: w górę zawsze (naprawia typy, w których włączono limit przed tą
-- migracją — tam licznik jest zaniżony i kasa sprzedaje ponad pulę), w dół tylko bez rezerwacji
-- i zmian typu w ostatnich 5 minutach. Tylko aktywne wydarzenia: zakończone nic już nie sprzedają,
-- a migracja trzyma blokadę tabeli ticket_types (ADD COLUMN) do końca, więc praca ma być krótka.
DO $$
DECLARE
  v_event uuid;
  v_up    int := 0;
  v_down  int := 0;
  v_held  int := 0;
  v_row   record;
BEGIN
  FOR v_event IN SELECT x.event_id FROM public.ticket_pool_events_to_reconcile() x LOOP
    FOR v_row IN SELECT * FROM public.reconcile_ticket_pools(v_event, true) LOOP
      IF NOT v_row.fixed THEN
        v_held := v_held + 1;
      ELSIF v_row.recounted > v_row.stored THEN
        v_up := v_up + 1;
      ELSE
        v_down := v_down + 1;
      END IF;
    END LOOP;
  END LOOP;
  RAISE NOTICE 'ticket pools reconciled: up=%, down=%, held=%', v_up, v_down, v_held;
END;
$$;

RESET lock_timeout;

NOTIFY pgrst, 'reload schema';
