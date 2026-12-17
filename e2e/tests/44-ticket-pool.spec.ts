import { expect, test } from "@playwright/test";
import { admin, anon } from "../helpers";

// Licznik puli biletów (migracja 20261231110000_ticket_pool_counter.sql) na lokalnym Supabase:
// równoległe rezerwacje przy limicie, przeliczenie przy włączeniu limitu, kontrola spójności
// (raport, korekta, osłona świeżej rezerwacji), atomowe wygaszanie porzuconych zamówień, atomowe anulowanie
// po nieudanej płatności i oznaczenie opłaconego zamówienia bez biletu, oraz zgodność
// effective_sold z dotychczasowym get_ticket_types_with_availability (paid + active_pending).
//
// Bez przeglądarki — tylko baza (klient service_role). Plik jest niezależny od innych: tworzy własne
// wydarzenie w organizacji E2E.

test.describe.configure({ mode: "serial" });

const SUFFIX = Date.now().toString(36);
const MIN = 60 * 1000;

type Fixture = { eventId: string };
let fixture: Fixture | null = null;

function at(daysFromNow: number, hour: number) {
  const d = new Date();
  d.setUTCDate(d.getUTCDate() + daysFromNow);
  d.setUTCHours(hour, 0, 0, 0);
  return d.toISOString();
}

async function ensureEvent(): Promise<Fixture> {
  if (fixture) return fixture;
  const db = admin();
  const { data: org, error: orgErr } = await db.from("organizations").select("id").eq("slug", "e2e-org").single();
  if (orgErr || !org) throw new Error(`[44] organizacja E2E: ${orgErr?.message ?? "brak"}`);
  const { data: ev, error } = await db
    .from("events")
    .insert({
      organization_id: org.id,
      slug: `e2e-44-pula-${SUFFIX}`,
      name: "E2E44 Pula biletów",
      status: "published",
      requires_approval: false,
      timezone: "Europe/Warsaw",
      starts_at: at(10, 8),
      ends_at: at(10, 16),
    })
    .select("id")
    .single();
  if (error || !ev) throw new Error(`[44] wydarzenie: ${error?.message ?? "brak"}`);
  fixture = { eventId: ev.id };
  return fixture;
}

async function insertTicketType(row: Record<string, unknown>): Promise<string> {
  const { eventId } = await ensureEvent();
  const { data, error } = await admin()
    .from("ticket_types")
    .insert({ event_id: eventId, price: 0, ...row })
    .select("id")
    .single();
  if (error || !data) throw new Error(`[44] typ biletu: ${error?.message}`);
  return data.id as string;
}

let orderSeq = 0;

/** Zamówienie z jedną pozycją (bez rezerwacji puli — rezerwację robi wywołujący, jak kasa). */
async function insertOrder(
  ticketTypeId: string,
  opts: { status: string; prefix?: "p24" | "free"; ageMinutes?: number; total?: number; quantity?: number },
): Promise<string> {
  const { eventId } = await ensureEvent();
  const db = admin();
  orderSeq++;
  const created = new Date(Date.now() - (opts.ageMinutes ?? 0) * MIN).toISOString();
  const { data, error } = await db
    .from("orders")
    .insert({
      event_id: eventId,
      buyer_name: `Kupujący ${orderSeq}`,
      buyer_email: `kupujacy.${orderSeq}.44.${SUFFIX}@e2e.test`,
      status: opts.status,
      total_amount: opts.total ?? 0,
      currency: "PLN",
      p24_session_id: `${opts.prefix ?? "p24"}_e2e44_${SUFFIX}_${orderSeq}`,
      created_at: created,
      paid_at: opts.status === "paid" ? created : null,
    })
    .select("id")
    .single();
  if (error || !data) throw new Error(`[44] zamówienie: ${error?.message}`);
  const qty = opts.quantity ?? 1;
  const { error: itemErr } = await db
    .from("order_items")
    .insert({ order_id: data.id, ticket_type_id: ticketTypeId, quantity: qty, unit_price: 0, line_total: 0 });
  if (itemErr) throw new Error(`[44] pozycja: ${itemErr.message}`);
  return data.id as string;
}

async function insertAttendee(label: string): Promise<{ id: string; check_in_token: string }> {
  const { eventId } = await ensureEvent();
  const { data, error } = await admin()
    .from("attendees")
    .insert({
      event_id: eventId,
      first_name: "Uczestnik",
      last_name: `${label}${SUFFIX}`,
      email: `${label}.44.${SUFFIX}@e2e.test`,
      status: "approved",
    })
    .select("id, check_in_token")
    .single();
  if (error || !data) throw new Error(`[44] uczestnik: ${error?.message}`);
  return data as { id: string; check_in_token: string };
}

async function insertTicket(orderId: string, ticketTypeId: string, attendee: { id: string; check_in_token: string }) {
  const { eventId } = await ensureEvent();
  const { error } = await admin().from("tickets").insert({
    order_id: orderId,
    ticket_type_id: ticketTypeId,
    event_id: eventId,
    holder_name: "Uczestnik",
    holder_email: `bilet.${attendee.id}@e2e.test`,
    ticket_token: attendee.check_in_token,
    attendee_id: attendee.id,
    status: "valid",
  });
  if (error) throw new Error(`[44] bilet: ${error.message}`);
}

async function reserve(ticketTypeId: string, quantity = 1): Promise<boolean> {
  const { data, error } = await admin().rpc("try_reserve_ticket_quantity", {
    p_ticket_type_id: ticketTypeId,
    p_quantity: quantity,
  });
  if (error) throw new Error(`[44] rezerwacja: ${error.message}`);
  return data === true;
}

async function ticketType(id: string) {
  const { data, error } = await admin()
    .from("ticket_types")
    .select("quantity_total, quantity_sold, last_reserved_at")
    .eq("id", id)
    .single();
  if (error || !data) throw new Error(`[44] odczyt typu: ${error?.message}`);
  return data as { quantity_total: number | null; quantity_sold: number; last_reserved_at: string | null };
}

/** Licznik ustawiony „ręcznie” (dryf) i znacznik ostatniej rezerwacji. */
async function setCounter(id: string, sold: number, reservedMinutesAgo: number) {
  const { error } = await admin()
    .from("ticket_types")
    .update({ quantity_sold: sold, last_reserved_at: new Date(Date.now() - reservedMinutesAgo * MIN).toISOString() })
    .eq("id", id);
  if (error) throw new Error(`[44] licznik: ${error.message}`);
}

type ReconcileRow = { ticket_type_id: string; stored: number; recounted: number; fixed: boolean };

async function reconcile(fix: boolean): Promise<ReconcileRow[]> {
  const { eventId } = await ensureEvent();
  const { data, error } = await admin().rpc("reconcile_ticket_pools", { p_event_id: eventId, p_fix: fix });
  if (error) throw new Error(`[44] reconcile: ${error.message}`);
  return (data ?? []) as ReconcileRow[];
}

/** effective_sold (nowe RPC) i paid + active_pending (stare RPC) dla jednego typu. */
async function bothViews(id: string): Promise<{ effective: number | null; legacy: number }> {
  const { eventId } = await ensureEvent();
  const db = admin();
  const [fresh, old] = await Promise.all([
    db.rpc("get_public_ticket_availability", { p_event_id: eventId }),
    db.rpc("get_ticket_types_with_availability", { p_event_id: eventId }),
  ]);
  if (fresh.error) throw new Error(`[44] nowa dostępność: ${fresh.error.message}`);
  if (old.error) throw new Error(`[44] stara dostępność: ${old.error.message}`);
  const n = (fresh.data as { id: string; effective_sold: number | null }[]).find((r) => r.id === id);
  const o = (old.data as { id: string; paid_quantity: number; active_pending_quantity: number }[]).find((r) => r.id === id);
  if (!n || !o) throw new Error("[44] brak typu w odczycie dostępności");
  return { effective: n.effective_sold, legacy: o.paid_quantity + o.active_pending_quantity };
}

test("równoległe rezerwacje przy limicie: dokładnie tyle sukcesów, ile miejsc", async () => {
  const id = await insertTicketType({ name: "E2E44 Równoległe", quantity_total: 10 });
  const results = await Promise.all(Array.from({ length: 50 }, () => reserve(id)));
  expect(results.filter(Boolean)).toHaveLength(10);
  const tt = await ticketType(id);
  expect(tt.quantity_sold).toBe(10);
  expect(tt.last_reserved_at, "rezerwacja zapisuje znacznik").not.toBeNull();
  expect(await reserve(id), "pula wyczerpana").toBe(false);
});

test("funkcje puli niedostępne dla klucza publicznego (anon)", async () => {
  const id = await insertTicketType({ name: "E2E44 Anon", quantity_total: 5 });
  const client = anon();
  for (const [fn, args] of [
    ["try_reserve_ticket_quantity", { p_ticket_type_id: id, p_quantity: 1 }],
    ["unreserve_ticket_quantity", { p_ticket_type_id: id, p_quantity: 1 }],
    ["reconcile_ticket_pools", { p_event_id: null, p_fix: true }],
    ["expire_pending_orders", { p_limit: 1 }],
    ["cancel_pending_order_release", { p_order_id: "00000000-0000-0000-0000-000000000000", p_p24_order_id: null }],
    ["mark_paid_order_overbooked", { p_order_id: "00000000-0000-0000-0000-000000000000" }],
    ["get_public_ticket_availability", { p_event_id: (await ensureEvent()).eventId }],
  ] as const) {
    const { error } = await client.rpc(fn, args);
    expect(error, fn).not.toBeNull();
  }
  expect((await ticketType(id)).quantity_sold).toBe(0);
});

test("włączenie limitu w typie bez limitu przelicza licznik (bez nadsprzedaży)", async () => {
  const id = await insertTicketType({ name: "E2E44 Bez limitu", quantity_total: null });
  // Kasa nie rezerwuje puli dla typu bez limitu — licznik zostaje 0, choć sprzedaż jest.
  await insertOrder(id, { status: "paid", prefix: "free" });
  await insertOrder(id, { status: "paid", prefix: "free" });
  await insertOrder(id, { status: "paid", prefix: "free" });
  await insertOrder(id, { status: "pending" }); // aktywna rezerwacja — zajmuje miejsce
  await insertOrder(id, { status: "cancelled" }); // nie zajmuje
  await insertOrder(id, { status: "paid_overbooked" }); // nie zajmuje
  await insertOrder(id, { status: "failed" }); // nie zajmuje
  // Opłacone zamówienie z anulowanym biletem (usunięty uczestnik) — miejsce wróciło do puli.
  const att = await insertAttendee("anulowany");
  const withCancelled = await insertOrder(id, { status: "paid", total: 1000 });
  await insertTicket(withCancelled, id, att);
  await admin().from("tickets").update({ status: "cancelled" }).eq("order_id", withCancelled);
  expect((await ticketType(id)).quantity_sold).toBe(0);

  const { error } = await admin().from("ticket_types").update({ quantity_total: 4 }).eq("id", id);
  expect(error).toBeNull();
  expect((await ticketType(id)).quantity_sold, "3 opłacone + 1 oczekujące").toBe(4);
  expect(await reserve(id), "pula pełna po włączeniu limitu").toBe(false);

  // Zmiana limitu N → M nie przelicza (licznik prowadzony przez rezerwacje).
  await setCounter(id, 2, 60);
  await admin().from("ticket_types").update({ quantity_total: 6 }).eq("id", id);
  expect((await ticketType(id)).quantity_sold).toBe(2);
});

test("kontrola spójności: raport bez zmian, korekta, osłona świeżej rezerwacji przy korekcie w dół", async () => {
  const id = await insertTicketType({ name: "E2E44 Dryf", quantity_total: 10 });
  await insertOrder(id, { status: "paid", prefix: "free" });
  await insertOrder(id, { status: "paid", prefix: "free" });
  const mine = (rows: ReconcileRow[]) => rows.filter((r) => r.ticket_type_id === id);

  // Licznik za wysoki (np. wyciek po awarii), ostatnia rezerwacja dawno.
  await setCounter(id, 5, 60);
  const { eventId } = await ensureEvent();
  expect(mine(await reconcile(false))).toEqual([
    { ticket_type_id: id, event_id: eventId, stored: 5, recounted: 2, fixed: false },
  ]);
  expect((await ticketType(id)).quantity_sold, "raport nic nie zmienia").toBe(5);
  expect(mine(await reconcile(true))).toMatchObject([{ stored: 5, recounted: 2, fixed: true }]);
  expect((await ticketType(id)).quantity_sold).toBe(2);
  expect(mine(await reconcile(true)), "po korekcie bez dryfu").toEqual([]);

  // Świeża rezerwacja (zamówienie jeszcze niezapisane): korekta w dół wstrzymana.
  await setCounter(id, 5, 1);
  expect(mine(await reconcile(true))).toMatchObject([{ stored: 5, recounted: 2, fixed: false }]);
  expect((await ticketType(id)).quantity_sold).toBe(5);

  // Licznik za niski (ryzyko nadsprzedaży): korekta w górę zawsze, także tuż po rezerwacji.
  await setCounter(id, 0, 0);
  expect(mine(await reconcile(true))).toMatchObject([{ stored: 0, recounted: 2, fixed: true }]);
  expect((await ticketType(id)).quantity_sold).toBe(2);
});

test("expire_pending_orders: porzucone zamówienia P24 anulowane i miejsca zwolnione w jednej transakcji", async () => {
  const id = await insertTicketType({ name: "E2E44 Wygasanie", quantity_total: 10 });
  const old1 = await insertOrder(id, { status: "pending", ageMinutes: 30 });
  const old2 = await insertOrder(id, { status: "pending", ageMinutes: 45, quantity: 2 });
  const fresh = await insertOrder(id, { status: "pending", ageMinutes: 5 });
  const notP24 = await insertOrder(id, { status: "pending", prefix: "free", ageMinutes: 30 });
  const paid = await insertOrder(id, { status: "paid", prefix: "free", ageMinutes: 60 });
  // Licznik zgodny z kasą: każda pozycja zarezerwowana.
  await setCounter(id, 1 + 2 + 1 + 1 + 1, 60);

  const { data, error } = await admin().rpc("expire_pending_orders", { p_limit: 5000 });
  expect(error).toBeNull();
  const row = (data as { cancelled_orders: number; released_quantity: number; ticket_type_ids: string[] }[])[0];
  expect(row.cancelled_orders).toBeGreaterThanOrEqual(2);
  expect(row.ticket_type_ids).toContain(id);

  const { data: orders } = await admin().from("orders").select("id, status").in("id", [old1, old2, fresh, notP24, paid]);
  const status = Object.fromEntries((orders ?? []).map((o) => [o.id, o.status]));
  expect(status).toEqual({ [old1]: "cancelled", [old2]: "cancelled", [fresh]: "pending", [notP24]: "pending", [paid]: "paid" });
  expect((await ticketType(id)).quantity_sold, "zwolnione 1 + 2 miejsca").toBe(3);

  // Drugie wywołanie nic już nie robi z tymi zamówieniami.
  await admin().rpc("expire_pending_orders", { p_limit: 5000 });
  expect((await ticketType(id)).quantity_sold).toBe(3);
});

test("cancel_pending_order_release: pending → cancelled i miejsca zwolnione raz; ponowne wywołanie i inne statusy bez zmian", async () => {
  const db = admin();
  const id = await insertTicketType({ name: "E2E44 Płatność nieudana", quantity_total: 10 });
  const mine = async () => (await reconcile(false)).filter((r) => r.ticket_type_id === id);

  expect(await reserve(id, 2)).toBe(true);
  const failed = await insertOrder(id, { status: "pending", ageMinutes: 2, quantity: 2 });
  expect(await reserve(id)).toBe(true);
  const paid = await insertOrder(id, { status: "paid", prefix: "free" });
  expect((await ticketType(id)).quantity_sold).toBe(3);

  const first = await db.rpc("cancel_pending_order_release", { p_order_id: failed, p_p24_order_id: "e2e44-fail" });
  expect(first.error).toBeNull();
  expect(first.data, "zwolnione 2 miejsca").toBe(2);
  const { data: row } = await db.from("orders").select("status, p24_order_id").eq("id", failed).single();
  expect(row).toEqual({ status: "cancelled", p24_order_id: "e2e44-fail" });
  expect((await ticketType(id)).quantity_sold).toBe(1);
  expect(await mine(), "licznik zgodny z przeliczeniem").toEqual([]);

  // Ponowne powiadomienie: zamówienie już anulowane — bez drugiego zwolnienia.
  const second = await db.rpc("cancel_pending_order_release", { p_order_id: failed, p_p24_order_id: "e2e44-fail-2" });
  expect(second.error).toBeNull();
  expect(second.data).toBe(-1);
  expect((await ticketType(id)).quantity_sold).toBe(1);
  const { data: again } = await db.from("orders").select("p24_order_id").eq("id", failed).single();
  expect(again?.p24_order_id, "p24_order_id bez zmiany").toBe("e2e44-fail");

  // Zamówienie opłacone: bez zmian.
  const onPaid = await db.rpc("cancel_pending_order_release", { p_order_id: paid, p_p24_order_id: null });
  expect(onPaid.data).toBe(-1);
  const { data: paidRow } = await db.from("orders").select("status").eq("id", paid).single();
  expect(paidRow?.status).toBe("paid");
  expect((await ticketType(id)).quantity_sold).toBe(1);

  // Nieistniejące zamówienie: -1.
  const missing = await db.rpc("cancel_pending_order_release", { p_order_id: "00000000-0000-0000-0000-000000000000" });
  expect(missing.data).toBe(-1);

  // Typ bez limitu: zwolnienie jak w dotychczasowej pętli unreserve w webhooku.
  const unlimited = await insertTicketType({ name: "E2E44 Płatność nieudana (bez limitu)", quantity_total: null });
  expect(await reserve(unlimited)).toBe(true);
  const failedUnlimited = await insertOrder(unlimited, { status: "pending", ageMinutes: 1 });
  const u = await db.rpc("cancel_pending_order_release", { p_order_id: failedUnlimited });
  expect(u.data).toBe(1);
  expect((await ticketType(unlimited)).quantity_sold).toBe(0);
});

test("mark_paid_order_overbooked: paid bez biletu → paid_overbooked i miejsca zwolnione raz; z biletem bez zmian", async () => {
  const db = admin();
  const id = await insertTicketType({ name: "E2E44 Opłacone bez biletu", quantity_total: 10 });
  expect(await reserve(id, 2)).toBe(true);
  const noTicket = await insertOrder(id, { status: "paid", total: 2000, quantity: 2 });
  expect(await reserve(id)).toBe(true);
  const withTicket = await insertOrder(id, { status: "paid", total: 1000 });
  await insertTicket(withTicket, id, await insertAttendee("zbiletem"));
  expect((await ticketType(id)).quantity_sold).toBe(3);

  const first = await db.rpc("mark_paid_order_overbooked", { p_order_id: noTicket });
  expect(first.error).toBeNull();
  expect(first.data).toBe(2);
  const { data: row } = await db.from("orders").select("status").eq("id", noTicket).single();
  expect(row?.status).toBe("paid_overbooked");
  expect((await ticketType(id)).quantity_sold).toBe(1);
  expect((await reconcile(false)).filter((r) => r.ticket_type_id === id), "bez dryfu licznika").toEqual([]);

  expect((await db.rpc("mark_paid_order_overbooked", { p_order_id: noTicket })).data, "drugie wywołanie").toBe(-1);
  expect((await db.rpc("mark_paid_order_overbooked", { p_order_id: withTicket })).data, "zamówienie z biletem").toBe(-1);
  const { data: kept } = await db.from("orders").select("status").eq("id", withTicket).single();
  expect(kept?.status).toBe("paid");
  expect((await ticketType(id)).quantity_sold).toBe(1);
});

test("zgodność: effective_sold = paid + active_pending ze starego RPC w kolejnych scenariuszach", async () => {
  const { eventId } = await ensureEvent();
  const db = admin();
  const id = await insertTicketType({ name: "E2E44 Zgodność", quantity_total: 20 });
  const check = async (label: string) => {
    const v = await bothViews(id);
    expect(v.effective, label).toBe(v.legacy);
    expect((await reconcile(false)).filter((r) => r.ticket_type_id === id), `${label}: bez dryfu licznika`).toEqual([]);
  };
  await check("pusty typ");

  // Bilet darmowy (zamówienie od razu opłacone, bilet z uczestnikiem).
  expect(await reserve(id)).toBe(true);
  const freeAtt = await insertAttendee("darmowy");
  const freeOrder = await insertOrder(id, { status: "paid", prefix: "free" });
  await insertTicket(freeOrder, id, freeAtt);
  await check("bilet darmowy");

  // Płatność w toku (aktywna rezerwacja).
  expect(await reserve(id)).toBe(true);
  const pendingActive = await insertOrder(id, { status: "pending", ageMinutes: 1 });
  await check("aktywna rezerwacja");

  // Porzucona płatność (rezerwacja wygasła, zamówienie jeszcze nieanulowane).
  expect(await reserve(id)).toBe(true);
  await insertOrder(id, { status: "pending", ageMinutes: 30 });
  await check("wygasła rezerwacja");

  // Płatność nieudana (webhook: anulowanie i zwolnienie miejsca w jednej funkcji).
  expect(await reserve(id)).toBe(true);
  const failedPay = await insertOrder(id, { status: "pending", ageMinutes: 2 });
  const { data: releasedFailed } = await db.rpc("cancel_pending_order_release", { p_order_id: failedPay, p_p24_order_id: "e2e44-f" });
  expect(releasedFailed).toBe(1);
  await check("anulowana płatność");

  // Opłacone bez miejsca (paid_overbooked).
  expect(await reserve(id)).toBe(true);
  const overbooked = await insertOrder(id, { status: "pending", ageMinutes: 3 });
  const { data: ob } = await db.rpc("mark_order_overbooked", { p_order_id: overbooked, p_p24_order_id: "e2e44-ob" });
  expect(ob).toBe("paid_overbooked");
  await check("paid_overbooked");

  // Potwierdzona płatność aktywnej rezerwacji.
  const { data: confirmed } = await db.rpc("confirm_paid_order", { p_order_id: pendingActive, p_p24_order_id: "e2e44-ok" });
  expect(confirmed).toBe("paid");
  await check("opłacona rezerwacja");

  // Odrzucone zgłoszenie z biletem darmowym (bilet anulowany, zamówienie 0 zł anulowane, miejsce wraca).
  const { data: rejected } = await db.rpc("release_rejected_attendee_tickets", {
    p_event_id: eventId,
    p_attendee_id: freeAtt.id,
  });
  expect(rejected).toBe(1);
  await check("odrzucony uczestnik");

  // Usunięty uczestnik z opłaconym biletem (bilet anulowany, zamówienie zostaje opłacone).
  expect(await reserve(id)).toBe(true);
  const paidAtt = await insertAttendee("oplacony");
  const paidOrder = await insertOrder(id, { status: "paid", total: 4999 });
  await insertTicket(paidOrder, id, paidAtt);
  await check("opłacony bilet");
  const { data: released } = await db.rpc("release_deleted_attendee_tickets", {
    p_event_id: eventId,
    p_attendee_id: paidAtt.id,
  });
  expect(released).toBe(1);
  await check("usunięty uczestnik z opłaconym biletem");

  // Typ bez limitu: effective_sold = NULL (licznik nie jest prowadzony).
  const unlimited = await insertTicketType({ name: "E2E44 Bez limitu (widok)", quantity_total: null });
  await insertOrder(unlimited, { status: "paid", prefix: "free" });
  const v = await bothViews(unlimited);
  expect(v.effective).toBeNull();
  expect(v.legacy).toBe(1);
});
