// Generator obciążenia (bez zewnętrznych narzędzi, sam Node). Scenariusze:
//   sesja       — sala na sesji na żywo: każda osoba pobiera stan sesji (…/state) co 7–13 s (jak strona),
//                 część głosuje na pytania i odpowiada w ankiecie
//   strona      — przeglądanie: strona wydarzenia → agenda → sesja, z przerwami 3–8 s
//   rejestracja — N nowych osób wysyła formularz rejestracji w oknie --window sekund
//   checkin     — N osób przechodzi przez --stations stanowisk recepcji w oknie --window sekund
// Użycie: node loadtest/run.mjs <scenariusz> --vus 100,200,300,500 [--duration 120] [--window 60]
//         [--target staging] [--yes] [--max-errors 5]
// --max-errors: próg odsetka błędów (%); po jego przekroczeniu bieżący poziom kończy się wcześniej
// i kolejne poziomy się nie uruchamiają. Na stagingu domyślnie 5%, lokalnie bez progu.
import { execSync } from "node:child_process";
import {
  TARGET,
  actionId,
  appGet,
  attendeeCookie,
  callAction,
  callFormAction,
  confirmTarget,
  deploymentMarker,
  email,
  loadState,
  parseArgs,
  preflight,
  saveResult,
  sleep,
  summarize,
} from "./lib.mjs";
import { parseMaxErrors, shouldAbort } from "./target.mjs";

const args = parseArgs(process.argv.slice(2));
const scenario = args._[0];
const levels = String(args.vus ?? "100").split(",").map(Number);
const durationS = Number(args.duration ?? 120);
const windowS = Number(args.window ?? 60);
const maxErrors = parseMaxErrors(args["max-errors"], TARGET);
const st = loadState();
const L = st.live;
let aborted = false;

function dbTransactions() {
  if (TARGET !== "local") return NaN; // liczba transakcji tylko z lokalnej bazy w Dockerze
  try {
    const out = execSync(
      `docker exec supabase_db_${process.env.LT_PROJECT ?? "Event-Flow"} psql -U postgres -tAc "select xact_commit+xact_rollback from pg_stat_database where datname='postgres'"`,
      { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] },
    );
    return Number(out.trim());
  } catch {
    return NaN;
  }
}

async function timed(name, samples, fn) {
  const t0 = performance.now();
  let ok = false;
  let err = "";
  try {
    const r = await fn();
    const body = await r.text();
    ok = r.status < 400 && !/"status":"error"/.test(body);
    if (!ok) err = `HTTP ${r.status}${/"status":"error"/.test(body) ? " (błąd akcji)" : ""}`;
  } catch (e) {
    err = e?.name === "TimeoutError" ? "timeout" : String(e?.cause?.code ?? e?.message ?? e).slice(0, 60);
  }
  samples.push({ name, ok, ms: performance.now() - t0, err, t: Date.now() });
  if (!aborted && shouldAbort(samples, maxErrors)) {
    aborted = true;
    console.warn(`[stop] Odsetek błędów powyżej ${maxErrors}% — kończę bieżący poziom i nie uruchamiam kolejnych.`);
  }
}

const get = (path, cookie, rsc = false) => appGet(path, { cookie, rsc });

function byName(samples) {
  const groups = {};
  for (const s of samples) (groups[s.name] ??= []).push(s);
  return Object.fromEntries(Object.entries(groups).map(([k, v]) => [k, summarize(v)]));
}

// ---------- scenariusze ----------
async function sesja(vus) {
  const samples = [];
  const sessionPath = `/e/${L.slug}/agenda/${L.sessionId}`;
  const voteId = await actionId("setQuestionVote", st);
  const pollId = await actionId("answerPoll", st);
  const end = Date.now() + durationS * 1000;
  const users = st.attendees.slice(0, vus);
  await Promise.all(
    users.map(async (a, i) => {
      const cookie = attendeeCookie(L.id, a.token);
      await sleep(Math.random() * 10_000); // telefony nie odświeżają się w tej samej sekundzie
      let tick = 0;
      const myVotes = new Set(); // głos według intencji: na każde pytanie na przemian „tak” / „nie”
      while (Date.now() < end && !aborted) {
        const next = Date.now() + 7_000 + Math.random() * 6_000; // jak strona: 10 s ±30%
        await timed("stan sesji (…/state)", samples, () => get(`${sessionPath}/state`, cookie));
        // co ~5. odświeżenie: głos na pytanie albo odpowiedź w ankiecie
        if (Math.random() < 0.2) {
          if (tick % 2 === 0) {
            // pytania 0–39 zadali uczestnicy 0–39: nie głosujemy na własne
            let qi = (i + tick) % L.questionIds.length;
            if (qi === i) qi = (qi + 1) % L.questionIds.length;
            const q = L.questionIds[qi];
            const voted = !myVotes.has(q);
            if (voted) myVotes.add(q);
            else myVotes.delete(q);
            await timed("głos na pytanie (akcja)", samples, () => callAction(sessionPath, voteId, [L.slug, L.sessionId, q, voted], { cookie }));
          } else {
            const opt = L.pollOptions[(i + tick) % L.pollOptions.length];
            await timed("odpowiedź w ankiecie (akcja)", samples, () => callAction(sessionPath, pollId, [L.slug, L.sessionId, L.pollId, opt], { cookie }));
          }
        }
        tick++;
        await sleep(Math.max(0, next - Date.now()));
      }
    }),
  );
  return samples;
}

async function strona(vus) {
  const samples = [];
  const end = Date.now() + durationS * 1000;
  const users = st.attendees.slice(0, vus);
  const think = () => sleep(3000 + Math.random() * 5000);
  await Promise.all(
    users.map(async (a) => {
      const cookie = attendeeCookie(L.id, a.token);
      await sleep(Math.random() * 8000);
      while (Date.now() < end && !aborted) {
        await timed("strona wydarzenia", samples, () => get(`/e/${L.slug}`, cookie));
        await think();
        await timed("agenda", samples, () => get(`/e/${L.slug}/agenda`, cookie));
        await think();
        await timed("strona sesji", samples, () => get(`/e/${L.slug}/agenda/${L.sessionId}`, cookie));
        await think();
      }
    }),
  );
  return samples;
}

async function rejestracja(vus, levelIdx) {
  const samples = [];
  const R = st.register;
  const id = await actionId("registerAttendee", st);
  const tag = `${Date.now().toString(36)}-${levelIdx}`;
  await Promise.all(
    Array.from({ length: vus }, async (_, i) => {
      await sleep(Math.random() * windowS * 1000);
      if (aborted) return;
      await timed("rejestracja (formularz)", samples, () =>
        callFormAction(
          `/e/${R.slug}/register`,
          id,
          [R.id, R.slug],
          { first_name: `Nowy${i}`, last_name: "Rejestrujący", email: email(`r${i}-${tag}`), gdpr_consent: "on" },
          { headers: { "X-Forwarded-For": `10.${levelIdx}.${i >> 8}.${i & 255}` } },
        ),
      );
    }),
  );
  return samples;
}

async function checkin(vus, levelIdx) {
  const samples = [];
  const stations = Number(args.stations ?? 4);
  const id = await actionId("staffCheckInByQr", st);
  const path = `/e/${L.slug}/recepcja/${L.receptionToken}`;
  // każdy poziom używa innych osób (pula 600), żeby skan nie był „już zameldowany”
  const offset = [0, 100, 300, 0][levelIdx] ?? 0;
  const people = st.attendees.slice(offset, offset + vus);
  const arrivals = people.map((p) => ({ p, at: Date.now() + Math.random() * windowS * 1000 })).sort((a, b) => a.at - b.at);
  const queue = [...arrivals];
  const waits = [];
  await Promise.all(
    Array.from({ length: stations }, async () => {
      while (queue.length && !aborted) {
        const item = queue.shift();
        const delay = item.at - Date.now();
        if (delay > 0) await sleep(delay);
        waits.push(Date.now() - item.at);
        await timed("skan na recepcji (akcja)", samples, () => callAction(path, id, [L.receptionToken, item.p.checkIn]));
      }
    }),
  );
  waits.sort((a, b) => a - b);
  samples.queueWaitP95 = Math.round(waits[Math.ceil(waits.length * 0.95) - 1] ?? 0);
  samples.queueWaitMax = Math.round(waits[waits.length - 1] ?? 0);
  return samples;
}

const SCENARIOS = { sesja, strona, rejestracja, checkin };
if (!SCENARIOS[scenario]) {
  console.error(`Nieznany scenariusz. Dostępne: ${Object.keys(SCENARIOS).join(", ")}`);
  process.exit(1);
}

if (!levels.length || levels.some((n) => !Number.isInteger(n) || n < 1)) {
  console.error("--vus wymaga listy dodatnich liczb całkowitych, np. 50,100,200.");
  process.exit(1);
}
await confirmTarget(`Scenariusz „${scenario}”, poziomy ${levels.join(", ")} osób, próg błędów ${maxErrors}%`);
await preflight(st);
const marker = TARGET === "staging" ? await deploymentMarker(st) : null;

const results = [];
for (const [idx, vus] of levels.entries()) {
  if (scenario === "checkin" && idx === 3) {
    // 500 osób: reset zameldowań przed ostatnim poziomem
    const { admin } = await import("./lib.mjs");
    await admin().from("attendees").update({ checked_in_at: null, checked_in_by: null }).eq("event_id", L.id);
  }
  if (marker && (await deploymentMarker(st)) !== marker) {
    console.error("[stop] Gałąź staging ma nowe wdrożenie — identyfikatory akcji są nieaktualne. Uruchom test od nowa.");
    break;
  }
  const tx0 = dbTransactions();
  const t0 = Date.now();
  const samples = await SCENARIOS[scenario](vus, idx);
  const elapsed = (Date.now() - t0) / 1000;
  const tx = dbTransactions() - tx0;
  const res = {
    scenario,
    vus,
    seconds: Math.round(elapsed),
    rps: +(samples.length / elapsed).toFixed(1),
    dbTxPerRequest: Number.isFinite(tx) ? +(tx / samples.length).toFixed(1) : null,
    all: summarize(samples),
    byName: byName(samples),
    ...(samples.queueWaitP95 !== undefined ? { queueWaitP95: samples.queueWaitP95, queueWaitMax: samples.queueWaitMax } : {}),
  };
  results.push(res);
  console.log(JSON.stringify({ vus, rps: res.rps, dbTxPerRequest: res.dbTxPerRequest, ...res.all, queueWaitP95: res.queueWaitP95 }));
  for (const [k, v] of Object.entries(res.byName)) console.log(`   ${k}: n=${v.requests} p50=${v.p50} p95=${v.p95} p99=${v.p99} błędy=${v.errorRate}%`);
  if (aborted) {
    console.warn(`[stop] Przerwano na poziomie ${vus} osób (błędy ${res.all.errorRate}%).`);
    break;
  }
  await sleep(5000);
}
saveResult(`${scenario}-${Date.now()}`, results);
