// Usuwa dane z ostatniego seeda (organizacja „Load Test Org”, jej 3 wydarzenia z uczestnikami
// i konto organizatora) z bazy celu. Usuwa WYŁĄCZNIE identyfikatory zapisane w pliku stanu
// i tylko po sprawdzeniu, że należą do organizacji testowej (slug lt-org-…, wydarzenia lt-…).
// Użycie: node loadtest/cleanup.mjs [--target staging] [--yes]
import { admin, confirmTarget, loadState, removeState } from "./lib.mjs";

const st = loadState({ allowPartial: true });
const db = admin();
const eventIds = st.eventIds ?? [st.live?.id, st.register?.id, st.tickets?.id].filter(Boolean);
if (!st.orgId && !st.userId) throw new Error("Plik stanu nie zawiera danych seeda.");

// Asercje: wszystko, co usuwamy, musi wyglądać na dane z seeda.
const { data: org, error: orgErr } = st.orgId
  ? await db.from("organizations").select("id, slug, owner_user_id").eq("id", st.orgId).maybeSingle()
  : { data: null, error: null };
if (orgErr) throw new Error(`[organizacja] ${orgErr.message}`);
if (org && !org.slug.startsWith("lt-org-")) throw new Error(`Organizacja ${st.orgId} ma slug ${org.slug} — to nie są dane testowe. Przerwane.`);
if (org && st.userId && org.owner_user_id !== st.userId) throw new Error("Konto z pliku stanu nie jest właścicielem organizacji testowej. Przerwane.");
if (st.userId) {
  // Konto organizatora z seeda ma adres lt-<stamp>…; inne konto — nie ruszamy.
  const { data: u } = await db.auth.admin.getUserById(st.userId);
  if (u?.user && !u.user.email?.includes(`lt-${st.stamp}`)) throw new Error("Konto z pliku stanu nie wygląda na konto z seeda. Przerwane.");
}
const { data: events, error: evErr } = await db.from("events").select("id, slug, organization_id").in("id", eventIds);
if (evErr) throw new Error(`[wydarzenia] ${evErr.message}`);
for (const e of events) {
  if (e.organization_id !== st.orgId || !e.slug.startsWith("lt-")) {
    throw new Error(`Wydarzenie ${e.id} (${e.slug}) nie należy do organizacji testowej. Przerwane.`);
  }
}

await confirmTarget(`Usunięcie danych testowych: ${events.length} wydarzeń, organizacja ${org?.slug ?? "(już usunięta)"}`);

// Kolejność jak w supabase/cleanup/2026-10-20_test_data.sql: tabele bez kaskady do events
// (albo z RESTRICT) jawnie, od liści do korzenia; resztę usuwa kaskada z events.
const ORDER = [
  "event_analytics_log",
  "matches",
  "tickets",
  "orders",
  "polls",
  "quests",
  "rewards",
  "sessions",
  "speakers",
  "attendees",
  "partner_booth_request_items",
];
const ids = events.map((e) => e.id);
if (ids.length) {
  for (const table of ORDER) {
    const { error } = await db.from(table).delete().in("event_id", ids);
    if (error) throw new Error(`[${table}] ${error.message}`);
  }
  const { error } = await db.from("events").delete().in("id", ids);
  if (error) throw new Error(`[events] ${error.message}`);
}
if (org) {
  const { error } = await db.from("organizations").delete().eq("id", org.id);
  if (error) throw new Error(`[organizations] ${error.message}`);
}
if (st.userId) {
  const { error } = await db.auth.admin.deleteUser(st.userId);
  if (error && !/not.?found/i.test(error.message)) throw new Error(`[konto organizatora] ${error.message}`);
}

removeState();
console.log(`[cleanup] OK: usunięto ${ids.length} wydarzeń, organizację i konto organizatora z seeda.`);
