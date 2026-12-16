// Testy zapisów w tej samej chwili (poprawność, nie szybkość): wiele żądań naraz,
// potem sprawdzenie stanu w bazie celu. Każdy test zwraca ZALICZONY / NIEZALICZONY.
// Użycie: node loadtest/race.mjs [nazwa…] [--target staging] [--yes]
import {
  actionId,
  admin,
  attendeeCookie,
  callAction,
  callFormAction,
  confirmTarget,
  email,
  loadState,
  parseArgs,
  preflight,
  saveResult,
  sleep,
} from "./lib.mjs";

const st = loadState();
const L = st.live;
const db = admin();
const args = parseArgs(process.argv.slice(2));
const tag = Date.now().toString(36);
// Osoby wchodzą w ciągu 3 s (jak sala), ale żądania JEDNEJ osoby lecą naraz — to jest wyścig.
// Wszystkie 600 żądań w tej samej milisekundzie przepełnia kolejkę połączeń lokalnego serwera (ECONNREFUSED),
// czego na Vercelu nie ma, więc fałszowałoby wynik.
const spread = (fn) => sleep(Math.random() * 3000).then(fn);
const xff = (i) => ({ "X-Forwarded-For": `10.77.${i >> 8}.${i & 255}` });

async function statusOf(p) {
  try {
    const r = await p;
    const body = await r.text();
    return { http: r.status, redirect: r.headers.get("x-action-redirect"), body };
  } catch (e) {
    return { http: 0, body: String(e?.cause?.code ?? e?.name ?? e) };
  }
}

const TESTS = {
  // 30 osób naraz po 5 ostatnich darmowych biletów
  async ostatnieBilety() {
    const T = st.tickets;
    const id = await actionId("completeFreeCheckout", st);
    const res = await Promise.all(
      Array.from({ length: 30 }, (_, i) =>
        statusOf(
          callFormAction(
            `/e/${T.slug}/checkout?ticket=${T.ticketTypeId}`,
            id,
            [T.id, T.slug, T.ticketTypeId],
            { first_name: `Kupujący${i}`, last_name: "Wyścig", email: email(`bilet${i}-${tag}`), gdpr_consent: "on" },
            { headers: xff(i) },
          ),
        ),
      ),
    );
    const ok = res.filter((r) => r.redirect).length;
    const { data: tt } = await db.from("ticket_types").select("quantity_sold, quantity_total").eq("id", T.ticketTypeId).single();
    const { count: tickets } = await db.from("tickets").select("id", { count: "exact", head: true }).eq("ticket_type_id", T.ticketTypeId);
    const { count: attendees } = await db.from("attendees").select("id", { count: "exact", head: true }).eq("event_id", T.id);
    return {
      pass: ok <= T.quantity && tt.quantity_sold <= tt.quantity_total && (tickets ?? 0) <= T.quantity,
      details: { udaneZakupy: ok, pula: T.quantity, quantity_sold: tt.quantity_sold, biletyWBazie: tickets, uczestnicyWydarzenia: attendees, http: tally(res) },
    };
  },

  // ten sam e-mail wysłany 10 razy naraz (podwójne kliknięcie, kilka kart)
  async tenSamEmail() {
    const R = st.register;
    const id = await actionId("registerAttendee", st);
    const dup = email(`duplikat-${tag}`);
    const res = await Promise.all(
      Array.from({ length: 10 }, (_, i) =>
        statusOf(callFormAction(`/e/${R.slug}/register`, id, [R.id, R.slug], { first_name: "Podwójny", last_name: "Klik", email: dup, gdpr_consent: "on" }, { headers: xff(100 + i) })),
      ),
    );
    const { count } = await db.from("attendees").select("id", { count: "exact", head: true }).eq("event_id", R.id).ilike("email", dup);
    return { pass: count === 1, details: { rekordyZTymEmailem: count, oczekiwane: 1, http: tally(res) } };
  },

  // limit 10 pytań na osobę: 20 pytań wysłanych naraz
  async limitPytan() {
    const a = st.attendees[550];
    const id = await actionId("askQuestion", st);
    const path = `/e/${L.slug}/agenda/${L.sessionId}`;
    const cookie = attendeeCookie(L.id, a.token);
    const res = await Promise.all(
      Array.from({ length: 20 }, (_, i) => statusOf(callFormAction(path, id, [L.slug, L.sessionId], { content: `Pytanie z wyścigu ${i} ${tag}` }, { cookie }))),
    );
    const { count } = await db.from("questions").select("id", { count: "exact", head: true }).eq("session_id", L.sessionId).eq("attendee_id", a.id);
    return { pass: (count ?? 0) <= 10, details: { pytaniaWBazie: count, limit: 10, http: tally(res) } };
  },

  // ten sam kod QR zeskanowany naraz na 3 stanowiskach recepcji
  async podwojnySkan() {
    const a = st.attendees[560];
    await db.from("attendees").update({ checked_in_at: null, checked_in_by: null }).eq("id", a.id);
    const id = await actionId("staffCheckInByQr", st);
    const path = `/e/${L.slug}/recepcja/${L.receptionToken}`;
    const res = await Promise.all(Array.from({ length: 3 }, () => statusOf(callAction(path, id, [L.receptionToken, a.checkIn]))));
    const firstTime = res.filter((r) => /"alreadyCheckedIn":false/.test(r.body)).length;
    return { pass: firstTime === 1, details: { stanowiskaZWynikiem_zameldowano: firstTime, oczekiwane: 1, http: tally(res) } };
  },

  // 150 osób głosuje na jedno pytanie naraz, co trzecia klika „tak” i „nie” w tej samej chwili: licznik = liczba głosów
  async licznikGlosow() {
    const q = L.questionIds[39];
    const id = await actionId("setQuestionVote", st);
    const path = `/e/${L.slug}/agenda/${L.sessionId}`;
    const voters = st.attendees.slice(100, 250);
    const res = (await Promise.all(
      voters.flatMap((a, i) => {
        const cookie = attendeeCookie(L.id, a.token);
        const once = (voted) => statusOf(callAction(path, id, [L.slug, L.sessionId, q, voted], { cookie }));
        // co trzecia osoba: „tak” i „nie” naraz (wynik dowolny, ale licznik musi się zgadzać)
        return [spread(() => Promise.all(i % 3 === 0 ? [once(true), once(false)] : [once(true)]))];
      }),
    )).flat();
    const { data: qq } = await db.from("questions").select("vote_count").eq("id", q).single();
    const { count } = await db.from("question_votes").select("question_id", { count: "exact", head: true }).eq("question_id", q);
    return { pass: qq.vote_count === count, details: { vote_count: qq.vote_count, glosyWBazie: count, http: tally(res) } };
  },

  // 200 osób odpowiada w ankiecie, każda 3 razy naraz z różnymi odpowiedziami
  async ankieta() {
    const id = await actionId("answerPoll", st);
    const path = `/e/${L.slug}/agenda/${L.sessionId}`;
    const people = st.attendees.slice(300, 500);
    const ids = people.map((p) => p.id);
    await db.from("poll_answers").delete().eq("poll_id", L.pollId).in("attendee_id", ids);
    const res = (await Promise.all(
      people.flatMap((a) => {
        const cookie = attendeeCookie(L.id, a.token);
        return [spread(() => Promise.all(["a", "b", "c"].map((opt) => statusOf(callAction(path, id, [L.slug, L.sessionId, L.pollId, opt], { cookie })))))];
      }),
    )).flat();
    const { count } = await db.from("poll_answers").select("attendee_id", { count: "exact", head: true }).eq("poll_id", L.pollId).in("attendee_id", ids);
    return { pass: count === people.length, details: { odpowiedziWBazie: count, osoby: people.length, http: tally(res) } };
  },
};

function tally(res) {
  const out = {};
  for (const r of res) {
    const k = r.http === 0 ? `błąd sieci ${r.body}` : r.redirect ? `${r.http} przekierowanie` : /"status":"error"/.test(r.body) ? `${r.http} błąd akcji` : String(r.http);
    out[k] = (out[k] ?? 0) + 1;
  }
  return out;
}

const names = args._.length ? args._ : Object.keys(TESTS);
const unknown = names.filter((n) => !TESTS[n]);
if (unknown.length) {
  console.error(`Nieznane testy: ${unknown.join(", ")}. Dostępne: ${Object.keys(TESTS).join(", ")}`);
  process.exit(1);
}
await confirmTarget(`Testy wyścigów: ${names.join(", ")}`);
await preflight(st);
const results = {};
for (const n of names) {
  const r = await TESTS[n]();
  results[n] = r;
  console.log(`${r.pass ? "ZALICZONY   " : "NIEZALICZONY"} ${n} ${JSON.stringify(r.details)}`);
}
saveResult(`race-${tag}`, results);
