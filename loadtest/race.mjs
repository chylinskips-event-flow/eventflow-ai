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

// Ten sam odstęp ponowień co telefon (src/lib/engagement-live-core.ts: pollRetryDelay).
const POLL_RETRY_BUDGET_MS = 60_000;
const pollRetryDelay = (attempt, random) => Math.round(Math.min(1000 * 2 ** Math.max(0, attempt - 1), 8000) * (0.5 + random));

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

  // 200 osób odpowiada w ankiecie w ciągu 3 s, tak jak robi to telefon (session-engagement.tsx):
  // jedna próba naraz, wysyłany ostatni wybór, chwilowe błędy ponawiane z losowym odstępem do 60 s.
  // Co trzecia osoba zmienia zdanie zaraz po pierwszym wyborze. Zaliczony: każda osoba ma w bazie
  // swój OSTATNI wybór.
  async ankieta() {
    const id = await actionId("answerPoll", st);
    const path = `/e/${L.slug}/agenda/${L.sessionId}`;
    const people = st.attendees.slice(300, 500);
    const ids = people.map((p) => p.id);
    await db.from("poll_answers").delete().eq("poll_id", L.pollId).in("attendee_id", ids);
    const opts = ["a", "b", "c"];
    const res = [];
    const people_ = await Promise.all(
      people.map((a, i) =>
        spread(async () => {
          const cookie = attendeeCookie(L.id, a.token);
          const t0 = Date.now();
          let seq = Date.now();
          let desired = opts[i % 3];
          // zmiana zdania w trakcie pierwszego zapisu (wyśle się po nim — ostatni wybór wygrywa)
          const change = i % 3 === 0 ? sleep(Math.random() * 1500).then(() => { desired = opts[(i + 1) % 3]; seq = Math.max(Date.now(), seq + 1); }) : null;
          let attempt = 0;
          for (;;) {
            const sent = desired;
            const r = await statusOf(callAction(path, id, [L.slug, L.sessionId, L.pollId, sent, seq], { cookie }));
            res.push(r);
            const ok = r.http === 200 && /"status":"success"/.test(r.body);
            if (ok && desired === sent && change) await change; // zmiana zdania jeszcze przed nami
            if (ok && desired === sent) return { id: a.id, want: sent, ok: true, ms: Date.now() - t0, attempts: attempt + 1 };
            if (ok) continue; // nowszy wybór czeka — od razu
            // Jak telefon: każda odpowiedź inna niż wynik akcji (HTML 4xx/5xx, zerwane połączenie) to wyjątek → ponowienie.
            const retryable = r.http !== 200 || /"retryable":true/.test(r.body);
            if (!retryable || Date.now() - t0 > POLL_RETRY_BUDGET_MS) return { id: a.id, want: desired, ok: false, ms: Date.now() - t0, attempts: attempt + 1 };
            attempt += 1;
            await sleep(pollRetryDelay(attempt, Math.random()));
          }
        }),
      ),
    );
    const { data: saved } = await db.from("poll_answers").select("attendee_id, selected_option_id").eq("poll_id", L.pollId).in("attendee_id", ids);
    const byId = new Map((saved ?? []).map((r) => [r.attendee_id, r.selected_option_id]));
    const correct = people_.filter((p) => byId.get(p.id) === p.want).length;
    const ms = people_.filter((p) => p.ok).map((p) => p.ms).sort((x, y) => x - y);
    const q = (p) => (ms.length ? ms[Math.min(ms.length - 1, Math.floor(ms.length * p))] : null);
    return {
      pass: correct === people.length,
      details: {
        ostatniWyborWBazie: correct,
        osoby: people.length,
        zapisanePrzezKlienta: people_.filter((p) => p.ok).length,
        czasDoZapisu: { p50: q(0.5), p95: q(0.95), max: ms.at(-1) ?? null },
        zPonowieniami: people_.filter((p) => p.attempts > 1).length,
        zadan: res.length,
        http: tally(res),
      },
    };
  },

  // Zalew bez zachowania telefonu: 200 osób, każda 3 odpowiedzi naraz (600 żądań, bez ponawiania).
  // Telefon tak nie wysyła — test pokazuje zapas serwera. Uruchamiany tylko z nazwy: race.mjs ankietaZalew
  async ankietaZalew() {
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

// Uruchamiane tylko z nazwy (nie w domyślnym zestawie).
const ON_DEMAND = new Set(["ankietaZalew"]);
const names = args._.length ? args._ : Object.keys(TESTS).filter((n) => !ON_DEMAND.has(n));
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
