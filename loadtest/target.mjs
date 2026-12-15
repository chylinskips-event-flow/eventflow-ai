// Cel testów obciążenia i bezpieczniki. Czyste funkcje (bez sieci i plików), żeby dało się je
// przetestować jednostkowo. Dwa cele:
//   local   — lokalny Supabase w Dockerze + lokalny `next start` (domyślnie)
//   staging — osobny projekt Supabase + Preview gałęzi `staging` na Vercelu (docs/srodowisko-testowe.md)
// Produkcja NIE jest celem: każdy z bezpieczników poniżej z osobna blokuje start.

export const TARGETS = ["local", "staging"];

// Domeny produkcyjne Eventro: apex, www, subdomeny wydarzeń.
const PRODUCTION_HOST = /(^|\.)eventro\.pl$/i;
// Stały adres Preview gałęzi DOKŁADNIE `staging` na Vercelu: <projekt>-git-staging-<zespół>.vercel.app.
// Preview innych gałęzi (także z „staging” w nazwie, np. feat/loadtest-staging) korzysta z bazy
// produkcyjnej, więc nie może przejść.
const STAGING_BRANCH_HOST = /^(?:(?!-git-)[a-z0-9-])+-git-staging-[a-z0-9-]+\.vercel\.app$/;
// Ref projektu Supabase: 20 małych liter i cyfr (np. abcdefghijklmnopqrst).
const SUPABASE_REF = /^[a-z0-9]{20}$/;

/** Cel z argumentu `--target` albo zmiennej LT_TARGET; domyślnie local. */
export function resolveTarget(argv = [], env = {}) {
  let raw = env.LT_TARGET;
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === "--target") {
      raw = argv[i + 1];
      if (raw === undefined || raw.startsWith("--")) throw new Error("--target wymaga wartości (local albo staging).");
    } else if (argv[i].startsWith("--target=")) raw = argv[i].slice("--target=".length);
  }
  const target = (raw ?? "local").trim().toLowerCase();
  if (!TARGETS.includes(target)) {
    throw new Error(`Nieznany cel „${raw}”. Dostępne: ${TARGETS.join(", ")}.`);
  }
  return target;
}

/** Prosty parser pliku KLUCZ=wartość (komentarze #, puste linie, cudzysłowy wokół wartości). */
export function parseEnvFile(text) {
  const out = {};
  for (const line of String(text).split(/\r?\n/)) {
    const m = /^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/.exec(line);
    if (!m || line.trim().startsWith("#")) continue;
    let value = m[2];
    if (/^(["']).*\1$/.test(value)) value = value.slice(1, -1);
    out[m[1]] = value;
  }
  return out;
}

/** Ref projektu z adresu https://<ref>.supabase.co — bez ścieżki (np. /rest/v1) i bez portu. */
export function supabaseRef(url) {
  let u;
  try {
    u = new URL(String(url));
  } catch {
    return null;
  }
  if (u.protocol !== "https:" || u.port || u.search || u.hash) return null;
  if (u.pathname !== "/" && u.pathname !== "") return null;
  const m = /^([a-z0-9]+)\.supabase\.co$/.exec(u.hostname);
  return m && SUPABASE_REF.test(m[1]) ? m[1] : null;
}

/** Ładunek klucza JWT (stare klucze anon/service_role Supabase) albo null. */
export function jwtPayload(key) {
  const parts = String(key ?? "").split(".");
  if (parts.length !== 3 || !parts[0].startsWith("eyJ")) return null;
  try {
    const json = Buffer.from(parts[1].replace(/-/g, "+").replace(/_/g, "/"), "base64").toString("utf8");
    const payload = JSON.parse(json);
    return payload && typeof payload === "object" ? payload : null;
  } catch {
    return null;
  }
}

/**
 * Sprawdza konfigurację celu staging (zawartość loadtest/.env.staging).
 * Zwraca { appUrl, supabaseUrl, ref, serviceRoleKey, bypassSecret, warnings }
 * albo rzuca błąd z listą wszystkich problemów naraz.
 */
export function checkStagingConfig(env) {
  const problems = [];
  const warnings = [];

  // 1. Adres aplikacji: https, bez ścieżki, nie domena produkcyjna, w nazwie „staging”.
  let appUrl = null;
  try {
    const u = new URL(String(env.LT_APP_URL ?? ""));
    if (u.protocol !== "https:") problems.push("LT_APP_URL musi zaczynać się od https://.");
    if (u.pathname !== "/" || u.search || u.hash) problems.push("LT_APP_URL ma być samym adresem, bez ścieżki (np. https://…vercel.app).");
    // Kropka na końcu (staging.eventro.pl.) to ta sama domena — porównujemy bez niej.
    const host = u.hostname.toLowerCase().replace(/\.+$/, "");
    if (u.hostname.endsWith(".")) problems.push("LT_APP_URL ma kropkę na końcu nazwy hosta — usuń ją.");
    if (PRODUCTION_HOST.test(host)) problems.push(`LT_APP_URL wskazuje produkcję (${host}). Testy obciążenia tylko na stagingu.`);
    else if (!STAGING_BRANCH_HOST.test(host)) {
      problems.push(`LT_APP_URL (${host}) to nie adres Preview gałęzi staging — oczekiwany <projekt>-git-staging-<zespół>.vercel.app.`);
    }
    appUrl = u.origin;
  } catch {
    problems.push("Brak albo błędny LT_APP_URL.");
  }

  // 2. Projekt Supabase stagingu: sam adres https://<ref>.supabase.co.
  const ref = supabaseRef(env.LT_SUPABASE_URL);
  if (!ref) problems.push("LT_SUPABASE_URL ma mieć postać https://<ref>.supabase.co (bez /rest/v1 i bez ukośnika na końcu).");

  // 3. Ref produkcji jest wymagany: bez niego nie da się sprawdzić, że to nie produkcja.
  const prodRef = String(env.LT_PRODUCTION_SUPABASE_REF ?? "").trim();
  if (!SUPABASE_REF.test(prodRef)) {
    problems.push("Brak albo błędny LT_PRODUCTION_SUPABASE_REF (ref projektu PRODUKCYJNEGO, 20 znaków) — potrzebny do bezpiecznika.");
  } else if (ref && ref === prodRef) {
    problems.push("LT_SUPABASE_URL wskazuje projekt PRODUKCYJNY (ten sam ref co LT_PRODUCTION_SUPABASE_REF). Odmowa.");
  }

  // 4. Klucz service_role: stary klucz JWT musi mieć rolę service_role i ref stagingu.
  const key = String(env.LT_SUPABASE_SERVICE_ROLE_KEY ?? "").trim();
  if (!key) {
    problems.push("Brak LT_SUPABASE_SERVICE_ROLE_KEY.");
  } else if (key.startsWith("sb_secret_")) {
    warnings.push("LT_SUPABASE_SERVICE_ROLE_KEY to nowy klucz sb_secret_… — nie da się z niego odczytać projektu; projekt sprawdzam tylko po LT_SUPABASE_URL.");
  } else {
    const payload = jwtPayload(key);
    if (!payload) problems.push("LT_SUPABASE_SERVICE_ROLE_KEY nie jest kluczem Supabase (oczekiwany eyJ… albo sb_secret_…).");
    else {
      if (payload.role !== "service_role") problems.push(`LT_SUPABASE_SERVICE_ROLE_KEY ma rolę „${payload.role}”, a potrzebna jest service_role (to nie jest klucz anon?).`);
      if (payload.ref && prodRef && payload.ref === prodRef) problems.push("LT_SUPABASE_SERVICE_ROLE_KEY należy do projektu PRODUKCYJNEGO. Odmowa.");
      else if (payload.ref && ref && payload.ref !== ref) problems.push(`LT_SUPABASE_SERVICE_ROLE_KEY należy do innego projektu (${payload.ref}) niż LT_SUPABASE_URL (${ref}).`);
    }
  }

  if (problems.length) {
    throw new Error(`Konfiguracja stagingu odrzucona:\n  - ${problems.join("\n  - ")}`);
  }
  return {
    appUrl,
    supabaseUrl: `https://${ref}.supabase.co`,
    ref,
    serviceRoleKey: key,
    bypassSecret: String(env.LT_VERCEL_BYPASS ?? "").trim() || null,
    warnings,
  };
}

/** Domena adresów e-mail uczestników testowych: na stagingu adres testowy Resend (udaje doręczenie). */
export function testEmail(target, localPart) {
  return target === "staging" ? `delivered+${localPart}@resend.dev` : `${localPart}@load.test`;
}

/**
 * Próg błędów z --max-errors (procent, dopuszczalne „5” albo „5%”). Bez flagi: staging 5%,
 * lokalnie bez progu. Błędna wartość to błąd — nie wyłącza bezpiecznika po cichu.
 */
export function parseMaxErrors(raw, target) {
  if (raw === undefined) return target === "staging" ? 5 : Infinity;
  const n = Number(String(raw).trim().replace(/%$/, ""));
  if (raw === true || !Number.isFinite(n) || n < 0 || n > 100) {
    throw new Error(`--max-errors wymaga liczby od 0 do 100 (procent błędów), dostałem „${raw === true ? "" : raw}”.`);
  }
  return n;
}

/** Czy przerwać poziom: odsetek błędów ponad próg, liczony dopiero od minimalnej liczby próbek. */
export function shouldAbort(samples, maxErrorPct, minSamples = 50) {
  if (!Number.isFinite(maxErrorPct) || samples.length < minSamples) return false;
  const failed = samples.reduce((n, s) => n + (s.ok ? 0 : 1), 0);
  return (failed / samples.length) * 100 > maxErrorPct;
}

// --- Identyfikatory Server Actions z wdrożonej aplikacji ---
// Next.js zmienia identyfikatory przy każdym buildzie, a staging jest budowany na Vercelu,
// więc nie da się ich wziąć z lokalnego .next. Odczytujemy je z tego, co aplikacja wysyła
// przeglądarce: z plików JS (akcje importowane w komponentach klienckich) albo z danych RSC
// strony (akcje przekazywane do komponentu jako właściwość, np. .bind(null, token)).

/** Ścieżki plików JS stron z HTML (z ewentualnym ?dpl=…), bez powtórzeń. */
export function scriptPathsFromHtml(html) {
  const out = new Set();
  for (const m of String(html).matchAll(/\/_next\/static\/[^"'\s\\<>]+?\.js(?:\?[^"'\s\\<>]*)?(?=["'\s\\<>])/g)) out.add(m[0]);
  return [...out];
}

/** Mapa nazwa → zbiór identyfikatorów z wywołań createServerReference w pliku JS. */
export function actionRefsFromScript(js, into = new Map()) {
  const re = /createServerReference\)?\(\s*"([0-9a-f]{40,})"\s*,[^"]{0,200}?"([A-Za-z_$][\w$]*)"\s*\)/g;
  for (const m of String(js).matchAll(re)) {
    if (!into.has(m[2])) into.set(m[2], new Set());
    into.get(m[2]).add(m[1]);
  }
  return into;
}

/** Identyfikator akcji przekazanej jako właściwość `prop` w danych RSC strony albo null. */
export function actionIdFromFlight(flight, prop) {
  const text = String(flight);
  const esc = prop.replace(/[$]/g, "\\$");
  // Wariant 1: właściwość wskazuje osobny wiersz modelu: "prop":"$h1f" … \n1f:{"id":"…"
  const ref = new RegExp(`"${esc}":"\\$h([0-9a-f]+)"`).exec(text);
  if (ref) {
    const row = new RegExp(`(?:^|\\n)${ref[1]}:\\{"id":"([0-9a-f]{40,})"`).exec(text);
    if (row) return row[1];
  }
  // Wariant 2: model wpisany od razu: "prop":{"id":"…"
  const inline = new RegExp(`"${esc}":\\{"id":"([0-9a-f]{40,})"`).exec(text);
  return inline ? inline[1] : null;
}

// Flagi bez wartości: nie mogą „zjeść” następnego argumentu (np. --yes ostatnieBilety).
const BOOLEAN_FLAGS = new Set(["yes", "build"]);

export function parseArgs(argv) {
  const out = { _: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith("--")) {
      const eq = a.indexOf("=");
      if (eq > 2) {
        out[a.slice(2, eq)] = a.slice(eq + 1);
        continue;
      }
      const key = a.slice(2);
      const next = argv[i + 1];
      if (BOOLEAN_FLAGS.has(key) || next === undefined || next.startsWith("--")) out[key] = true;
      else {
        out[key] = next;
        i++;
      }
    } else out._.push(a);
  }
  return out;
}
