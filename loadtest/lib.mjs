// Wspólne narzędzia testów obciążenia. Działają WYŁĄCZNIE na lokalnym Supabase (Docker)
// i lokalnym serwerze Next — adres bazy inny niż 127.0.0.1/localhost przerywa start.
import { execSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { createClient } from "@supabase/supabase-js";

export const HERE = dirname(fileURLToPath(import.meta.url));
export const ROOT = join(HERE, "..");
export const APP_PORT = Number(process.env.LT_APP_PORT ?? 3200);
export const MAIL_PORT = Number(process.env.LT_MAIL_PORT ?? 3299);
export const APP_URL = `http://localhost:${APP_PORT}`;
export const FAKE_MAIL_URL = `http://127.0.0.1:${MAIL_PORT}`;
const STATE_FILE = join(HERE, ".state.json");

let cachedSb = null;
export function localSupabase() {
  if (cachedSb) return cachedSb;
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
    throw new Error(`Odmowa: testy obciążenia tylko na lokalnym Supabase (dostałem ${host || "brak adresu"}).`);
  }
  cachedSb = {
    apiUrl,
    anonKey: env.ANON_KEY ?? env.PUBLISHABLE_KEY,
    serviceRoleKey: env.SERVICE_ROLE_KEY ?? env.SECRET_KEY,
    dbUrl: env.DB_URL,
  };
  return cachedSb;
}

export function admin() {
  const sb = localSupabase();
  return createClient(sb.apiUrl, sb.serviceRoleKey, { auth: { persistSession: false, autoRefreshToken: false } });
}

export async function must(label, p) {
  const { data, error } = await p;
  if (error || data === null || data === undefined) throw new Error(`[${label}] ${error?.message ?? "brak danych"}`);
  return data;
}

export function saveState(state) {
  writeFileSync(STATE_FILE, JSON.stringify(state, null, 2));
}
export function loadState() {
  if (!existsSync(STATE_FILE)) throw new Error("Brak loadtest/.state.json — najpierw: node loadtest/seed.mjs");
  return JSON.parse(readFileSync(STATE_FILE, "utf8"));
}

export function attendeeCookie(eventId, token) {
  const name = `eventflow_attendee_token_${eventId.toLowerCase().replace(/[^a-z0-9-]/g, "_")}`;
  return `${name}=${token}`;
}

// --- Identyfikatory Server Actions z bieżącego buildu (zmieniają się przy każdym buildzie) ---
let manifest = null;
export function actionId(fileSuffix, exportedName) {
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

/** Wywołanie Server Action: argumenty jako tablica JSON (bez FormData). */
export async function callAction(path, id, args, { cookie, timeoutMs = 60_000 } = {}) {
  const headers = { "Next-Action": id, Accept: "text/x-component", "Content-Type": "text/plain;charset=UTF-8" };
  if (cookie) headers.Cookie = cookie;
  return fetch(`${APP_URL}${path}`, { method: "POST", headers, body: JSON.stringify(args), redirect: "manual", signal: AbortSignal.timeout(timeoutMs) });
}

/** Wywołanie Server Action z formularzem (useActionState): bound args + prevState + FormData. */
export async function callFormAction(path, id, boundArgs, fields, { cookie, headers: extra = {}, timeoutMs = 60_000 } = {}) {
  // Kolejność jak w kliencie React: najpierw pola FormData, korzeń "0" na końcu (serwer czyta strumieniowo).
  const fd = new FormData();
  for (const [k, v] of Object.entries(fields)) {
    for (const item of Array.isArray(v) ? v : [v]) fd.append(`_1_${k}`, String(item));
  }
  fd.append("0", JSON.stringify([...boundArgs, { status: "idle" }, "$K1"]));
  const headers = { "Next-Action": id, Accept: "text/x-component", ...extra };
  if (cookie) headers.Cookie = cookie;
  return fetch(`${APP_URL}${path}`, { method: "POST", headers, body: fd, redirect: "manual", signal: AbortSignal.timeout(timeoutMs) });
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
  writeFileSync(join(dir, `${name}.json`), JSON.stringify(data, null, 2));
}

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export function parseArgs(argv) {
  const out = { _: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith("--")) {
      const key = a.slice(2);
      const next = argv[i + 1];
      if (next === undefined || next.startsWith("--")) out[key] = true;
      else {
        out[key] = next;
        i++;
      }
    } else out._.push(a);
  }
  return out;
}
