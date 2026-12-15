// Wspólne narzędzia testów obciążenia. Dwa cele (loadtest/target.mjs):
//   local   (domyślny) — lokalny Supabase w Dockerze + lokalny `next start`; adres bazy inny
//                        niż 127.0.0.1/localhost przerywa start
//   staging (--target staging) — osobny projekt Supabase + Preview gałęzi `staging`;
//                        konfiguracja w loadtest/.env.staging, bezpieczniki odrzucają produkcję
import { execSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync, mkdirSync, unlinkSync } from "node:fs";
import { dirname, join } from "node:path";
import http from "node:http";
import https from "node:https";
import { createInterface } from "node:readline/promises";
import { fileURLToPath } from "node:url";
import { createClient } from "@supabase/supabase-js";
import {
  actionIdFromFlight,
  actionRefsFromScript,
  checkStagingConfig,
  parseArgs,
  parseEnvFile,
  resolveTarget,
  scriptPathsFromHtml,
  testEmail,
} from "./target.mjs";

export { parseArgs };

export const HERE = dirname(fileURLToPath(import.meta.url));
export const ROOT = join(HERE, "..");
export const TARGET = resolveTarget(process.argv.slice(2), process.env);
export const APP_PORT = Number(process.env.LT_APP_PORT ?? 3200);
export const MAIL_PORT = Number(process.env.LT_MAIL_PORT ?? 3299);
export const FAKE_MAIL_URL = `http://127.0.0.1:${MAIL_PORT}`;
export const STAGING_ENV_FILE = join(HERE, ".env.staging");
// Każdy cel ma własny plik stanu, żeby dane lokalne i stagingowe się nie myliły.
const STATE_FILE = join(HERE, TARGET === "staging" ? ".state.staging.json" : ".state.json");

let stagingCfg = null;
function staging() {
  if (stagingCfg) return stagingCfg;
  if (!existsSync(STAGING_ENV_FILE)) {
    throw new Error("Brak loadtest/.env.staging — skopiuj loadtest/staging.env.example i uzupełnij (opis w loadtest/README.md).");
  }
  stagingCfg = checkStagingConfig(parseEnvFile(readFileSync(STAGING_ENV_FILE, "utf8")));
  for (const w of stagingCfg.warnings) console.warn(`[uwaga] ${w}`);
  return stagingCfg;
}

export const APP_URL = TARGET === "staging" ? staging().appUrl : `http://localhost:${APP_PORT}`;

let cachedSb = null;
/** Lokalny Supabase z `supabase status`; odmowa, gdy adres nie jest lokalny. */
export function localSupabase() {
  if (cachedSb) return cachedSb;
  if (TARGET !== "local") throw new Error("localSupabase() tylko dla celu local.");
  const raw = execSync("npx supabase status -o env", { cwd: ROOT, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
  const env = Object.fromEntries(
    raw
      .split(/\r?\n/)
      .map((line) => /^([A-Z_]+)="?(.*?)"?$/.exec(line.trim()))
      .filter(Boolean)
      .map((m) => [m[1], m[2]]),
  );
  const apiUrl = env.API_URL;
  const host = apiUrl ? new URL(apiUrl).hostname : "";
  if (host !== "127.0.0.1" && host !== "localhost") {
    throw new Error(`Odmowa: cel local wymaga lokalnego Supabase (dostałem ${host || "brak adresu"}).`);
  }
  cachedSb = {
    apiUrl,
    anonKey: env.ANON_KEY ?? env.PUBLISHABLE_KEY,
    serviceRoleKey: env.SERVICE_ROLE_KEY ?? env.SECRET_KEY,
    dbUrl: env.DB_URL,
  };
  return cachedSb;
}

/** Supabase bieżącego celu: { apiUrl, serviceRoleKey }. */
export function targetSupabase() {
  if (TARGET === "staging") {
    const cfg = staging();
    return { apiUrl: cfg.supabaseUrl, serviceRoleKey: cfg.serviceRoleKey };
  }
  return localSupabase();
}

export function admin() {
  const sb = targetSupabase();
  return createClient(sb.apiUrl, sb.serviceRoleKey, { auth: { persistSession: false, autoRefreshToken: false } });
}

/** Adres e-mail osoby testowej: na stagingu delivered+…@resend.dev (nic nie trafia do ludzi). */
export const email = (localPart) => testEmail(TARGET, localPart);

/** Nagłówki do każdego żądania do aplikacji (na stagingu: przepustka przez ochronę Preview). */
export function appHeaders(extra = {}) {
  const h = { ...extra };
  if (TARGET === "staging" && staging().bypassSecret) h["x-vercel-protection-bypass"] = staging().bypassSecret;
  return h;
}

/** Opis celu do wypisania przed startem. */
export function describeTarget() {
  if (TARGET === "staging") return `STAGING · aplikacja ${APP_URL} · Supabase ${staging().ref}`;
  return `LOCAL · aplikacja ${APP_URL} · Supabase lokalny`;
}

/**
 * Na stagingu: wypisuje cel i czeka na potwierdzenie „tak” (albo flaga --yes).
 * Lokalnie tylko wypisuje cel.
 */
export async function confirmTarget(action) {
  console.log(`[cel] ${describeTarget()}`);
  if (TARGET !== "staging" || process.argv.includes("--yes")) return;
  if (!process.stdin.isTTY) throw new Error("Staging bez terminala: dodaj --yes, jeśli na pewno chcesz uruchomić.");
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  const answer = (await rl.question(`${action} na STAGINGU. Wpisz „tak”, żeby kontynuować: `)).trim().toLowerCase();
  rl.close();
  if (answer !== "tak") {
    console.log("Przerwane.");
    process.exit(1);
  }
}

export async function must(label, p) {
  const { data, error } = await p;
  if (error || data === null || data === undefined) throw new Error(`[${label}] ${error?.message ?? "brak danych"}`);
  return data;
}

export function saveState(state) {
  writeFileSync(STATE_FILE, JSON.stringify({ target: TARGET, ...state }, null, 2));
}
export function loadState({ allowPartial = false } = {}) {
  const seedCmd = `node loadtest/seed.mjs${TARGET === "staging" ? " --target staging" : ""}`;
  if (!existsSync(STATE_FILE)) throw new Error(`Brak ${STATE_FILE.replace(ROOT, ".")} — najpierw: ${seedCmd}`);
  const st = JSON.parse(readFileSync(STATE_FILE, "utf8"));
  if ((st.target ?? "local") !== TARGET) throw new Error(`Plik stanu jest dla celu ${st.target}, a uruchamiasz ${TARGET}.`);
  if (st.partial && !allowPartial) {
    throw new Error(`Seed nie dokończył pracy. Usuń jego dane: node loadtest/cleanup.mjs${TARGET === "staging" ? " --target staging" : ""}, potem uruchom seed jeszcze raz.`);
  }
  return st;
}
export function hasState() {
  return existsSync(STATE_FILE);
}
export function removeState() {
  if (existsSync(STATE_FILE)) unlinkSync(STATE_FILE);
}

export function attendeeCookie(eventId, token) {
  const name = `eventflow_attendee_token_${eventId.toLowerCase().replace(/[^a-z0-9-]/g, "_")}`;
  return `${name}=${token}`;
}

// Żądania do aplikacji idą przez node:http(s) z własną pulą połączeń HTTP/1.1, a nie przez
// globalny fetch: fetch w Node wysyłał równoległe POST-y (Server Actions) jeden po drugim,
// co w pomiarach wyglądało jak kolejka po stronie serwera (sprawdzone curl-em równolegle).
const AGENTS = {
  "http:": new http.Agent({ keepAlive: true, maxSockets: Infinity }),
  "https:": new https.Agent({ keepAlive: true, maxSockets: Infinity }),
};

/** Żądanie do aplikacji (ścieżka względem APP_URL). */
export function appRequest(path, opts) {
  return requestUrl(`${APP_URL}${path}`, opts);
}

/** Żądanie HTTP(S); zwraca standardowy Response (bez podążania za przekierowaniami). */
export async function requestUrl(target, { method = "GET", headers = {}, body, timeoutMs = 60_000 } = {}) {
  const url = new URL(target);
  const lib = url.protocol === "https:" ? https : http;
  const signal = AbortSignal.timeout(timeoutMs);
  let payload = body;
  const outHeaders = { ...headers };
  if (body instanceof FormData) {
    const req = new Request(url, { method: "POST", body });
    payload = Buffer.from(await req.arrayBuffer());
    outHeaders["Content-Type"] = req.headers.get("content-type");
  }
  if (payload !== undefined) outHeaders["Content-Length"] = Buffer.byteLength(payload);
  return new Promise((resolve, reject) => {
    const rq = lib.request(url, { method, headers: outHeaders, agent: AGENTS[url.protocol], signal }, (res) => {
      const chunks = [];
      res.on("data", (c) => chunks.push(c));
      res.on("error", reject);
      res.on("end", () => {
        const h = new Headers();
        for (const [k, v] of Object.entries(res.headers)) for (const item of [].concat(v)) h.append(k, item);
        resolve(new Response(res.statusCode === 204 || res.statusCode === 304 ? null : Buffer.concat(chunks), { status: res.statusCode, headers: h }));
      });
    });
    rq.on("error", (e) => reject(signal.aborted ? signal.reason : e));
    if (payload !== undefined) rq.write(payload);
    rq.end();
  });
}

/** GET do aplikacji (opcjonalnie jako odświeżenie RSC). */
export function appGet(path, { cookie, rsc = false, timeoutMs = 60_000 } = {}) {
  const headers = appHeaders(rsc ? { RSC: "1" } : {});
  if (cookie) headers.Cookie = cookie;
  return appRequest(path, { headers, timeoutMs });
}

/** Nazwa wydarzenia na żywo z seeda — znacznik, że aplikacja czyta bazę seeda. */
export const LIVE_EVENT_NAME = "Konferencja testowa (obciążenie)";

/**
 * Sprawdzenie przed testem (oba cele): aplikacja musi widzieć dane z tej samej bazy, do której
 * pisze seed — strona wydarzenia z seeda odpowiada 200 i ma jego nazwę. Jeśli nie, aplikacja
 * stoi na innej bazie (np. produkcyjnej) — test się nie zaczyna.
 */
export async function preflight(st) {
  const r = await appGet(`/e/${st.live.slug}`, { timeoutMs: 30_000 });
  const body = await r.text();
  if (r.status !== 200 || !body.includes(LIVE_EVENT_NAME)) {
    throw new Error(
      `Aplikacja ${APP_URL} nie widzi wydarzenia z seeda (/e/${st.live.slug} → HTTP ${r.status}). ` +
        "Albo zmienne Supabase gałęzi staging wskazują inną bazę, albo seed jest nieaktualny. Test przerwany.",
    );
  }
}

// --- Identyfikatory Server Actions (zmieniają się przy każdym buildzie) ---
// local: z .next/server/server-reference-manifest.json lokalnego buildu;
// staging: z wdrożonej aplikacji (pliki JS stron albo dane RSC) — patrz target.mjs.

// Gdzie szukać każdej akcji: plik (local), strona i ewentualnie właściwość komponentu (staging).
const ACTIONS = {
  toggleQuestionVote: { file: "agenda/[sessionId]/actions.ts", page: (st) => `/e/${st.live.slug}/agenda/${st.live.sessionId}`, asAttendee: true },
  answerPoll: { file: "agenda/[sessionId]/actions.ts", page: (st) => `/e/${st.live.slug}/agenda/${st.live.sessionId}`, asAttendee: true },
  askQuestion: { file: "agenda/[sessionId]/actions.ts", page: (st) => `/e/${st.live.slug}/agenda/${st.live.sessionId}`, asAttendee: true },
  registerAttendee: { file: "register/actions.ts", page: (st) => `/e/${st.register.slug}/register` },
  completeFreeCheckout: { file: "checkout/actions.ts", page: (st) => `/e/${st.tickets.slug}/checkout?ticket=${st.tickets.ticketTypeId}` },
  staffCheckInByQr: {
    file: "recepcja/[token]/actions.ts",
    page: (st) => `/e/${st.live.slug}/recepcja/${st.live.receptionToken}`,
    prop: "checkInByQrAction",
  },
};

let manifest = null;
function manifestActionId(fileSuffix, exportedName) {
  if (!manifest) {
    const p = join(ROOT, ".next", "server", "server-reference-manifest.json");
    manifest = JSON.parse(readFileSync(p, "utf8"));
  }
  const suffix = fileSuffix.replace(/\\/g, "/");
  for (const [id, entry] of Object.entries(manifest.node ?? {})) {
    const file = String(entry.filename ?? "").replace(/\\/g, "/");
    if (file.endsWith(suffix) && entry.exportedName === exportedName) return id;
  }
  throw new Error(`Nie znaleziono akcji ${exportedName} w ${fileSuffix} (zbuduj aplikację: node loadtest/server.mjs --build)`);
}

const scriptCache = new Map();
async function fetchText(path, cookie) {
  const r = await appGet(path, { cookie, timeoutMs: 30_000 });
  const body = await r.text();
  if (r.status !== 200) throw new Error(`GET ${path} → HTTP ${r.status}`);
  return body;
}

/** Wszystkie akcje z plików JS strony: nazwa → zbiór identyfikatorów, plus pliki, których nie udało się pobrać. */
async function refsFromPage(path, cookie) {
  const html = await fetchText(path, cookie);
  const refs = new Map();
  const failed = [];
  for (const src of scriptPathsFromHtml(html)) {
    if (!scriptCache.has(src)) {
      try {
        scriptCache.set(src, await fetchText(src)); // tylko udane pobrania trafiają do pamięci
      } catch (e) {
        failed.push(`${src} (${e.name === "TimeoutError" ? "timeout" : e.message})`);
        continue;
      }
    }
    actionRefsFromScript(scriptCache.get(src), refs);
  }
  return { refs, failed };
}

/**
 * Znacznik wdrożenia: lista plików JS strony wydarzenia (nazwy z hashem zmieniają się z każdym
 * buildem). Jeśli w trakcie testu ktoś wdroży nową wersję gałęzi staging, identyfikatory akcji
 * przestają pasować — run.mjs sprawdza znacznik przed każdym poziomem.
 */
export async function deploymentMarker(st) {
  const html = await fetchText(`/e/${st.live.slug}`);
  return scriptPathsFromHtml(html).sort().join("|");
}

/** Odczyt identyfikatora akcji z wdrożonej aplikacji (bez lokalnego buildu). */
export async function discoverActionId(name, st) {
  const spec = ACTIONS[name];
  if (!spec) throw new Error(`Nieznana akcja ${name}`);
  const path = spec.page(st);
  const cookie = spec.asAttendee ? attendeeCookie(st.live.id, st.attendees[0].token) : undefined;
  if (spec.prop) {
    const r = await appGet(path, { cookie, rsc: true, timeoutMs: 30_000 });
    const flight = await r.text();
    const id = r.status === 200 ? actionIdFromFlight(flight, spec.prop) : null;
    if (!id) throw new Error(`Nie znaleziono akcji ${name} (właściwość ${spec.prop}) na ${path} (HTTP ${r.status}).`);
    return id;
  }
  const { refs, failed } = await refsFromPage(path, cookie);
  const ids = refs.get(name);
  if (!ids || ids.size === 0) {
    const why = failed.length ? ` Nie udało się pobrać: ${failed.join(", ")}.` : "";
    throw new Error(`Nie znaleziono akcji ${name} w plikach JS strony ${path}.${why}`);
  }
  if (ids.size > 1) throw new Error(`Akcja ${name} ma kilka identyfikatorów na ${path} — nie wiem, który wybrać.`);
  return [...ids][0];
}

const actionCache = new Map();
/** Identyfikator Server Action dla bieżącego celu. */
export async function actionId(name, st) {
  if (actionCache.has(name)) return actionCache.get(name);
  const spec = ACTIONS[name];
  if (!spec) throw new Error(`Nieznana akcja ${name}`);
  const id = TARGET === "local" ? manifestActionId(spec.file, name) : await discoverActionId(name, st);
  actionCache.set(name, id);
  return id;
}
export const ACTION_NAMES = Object.keys(ACTIONS);
/** Identyfikator z manifestu lokalnego buildu (do porównania w check-actions.mjs). */
export const localManifestActionId = (name) => manifestActionId(ACTIONS[name].file, name);

/** Wywołanie Server Action: argumenty jako tablica JSON (bez FormData). */
export async function callAction(path, id, args, { cookie, timeoutMs = 60_000 } = {}) {
  const headers = appHeaders({ "Next-Action": id, Accept: "text/x-component", "Content-Type": "text/plain;charset=UTF-8" });
  if (cookie) headers.Cookie = cookie;
  return appRequest(path, { method: "POST", headers, body: JSON.stringify(args), timeoutMs });
}

/** Wywołanie Server Action z formularzem (useActionState): bound args + prevState + FormData. */
export async function callFormAction(path, id, boundArgs, fields, { cookie, headers: extra = {}, timeoutMs = 60_000 } = {}) {
  // Kolejność jak w kliencie React: najpierw pola FormData, korzeń "0" na końcu (serwer czyta strumieniowo).
  const fd = new FormData();
  for (const [k, v] of Object.entries(fields)) {
    for (const item of Array.isArray(v) ? v : [v]) fd.append(`_1_${k}`, String(item));
  }
  fd.append("0", JSON.stringify([...boundArgs, { status: "idle" }, "$K1"]));
  const headers = appHeaders({ "Next-Action": id, Accept: "text/x-component", ...extra });
  if (cookie) headers.Cookie = cookie;
  return appRequest(path, { method: "POST", headers, body: fd, timeoutMs });
}

// --- Statystyki ---
export function percentile(sorted, p) {
  if (!sorted.length) return NaN;
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
  return sorted[idx];
}

export function summarize(samples) {
  const ok = samples.filter((s) => s.ok);
  const lat = samples.map((s) => s.ms).sort((a, b) => a - b);
  const errors = {};
  for (const s of samples) if (!s.ok) errors[s.err] = (errors[s.err] ?? 0) + 1;
  return {
    requests: samples.length,
    errorRate: samples.length ? +(((samples.length - ok.length) / samples.length) * 100).toFixed(2) : 0,
    p50: Math.round(percentile(lat, 50)),
    p95: Math.round(percentile(lat, 95)),
    p99: Math.round(percentile(lat, 99)),
    max: Math.round(lat[lat.length - 1] ?? NaN),
    errors,
  };
}

export function saveResult(name, data) {
  const dir = join(HERE, "wyniki");
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, `${TARGET}-${name}.json`), JSON.stringify(data, null, 2));
}

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
