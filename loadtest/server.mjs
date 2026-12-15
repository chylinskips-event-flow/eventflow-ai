// Serwer do testów obciążenia: atrapa maili (nic nie wychodzi do prawdziwych adresów)
// i build produkcyjny Next na lokalnym Supabase. Te same zmienne co w playwright.config.ts.
// Użycie: node loadtest/server.mjs [--build]   (bez --build używa istniejącego .next)
import { spawn, spawnSync } from "node:child_process";
import { APP_PORT, APP_URL, FAKE_MAIL_URL, MAIL_PORT, ROOT, TARGET, localSupabase, parseArgs, sleep } from "./lib.mjs";

if (TARGET !== "local") {
  console.error("server.mjs uruchamia lokalny serwer — na stagingu aplikacja działa na Vercelu (bez --target staging).");
  process.exit(1);
}

const args = parseArgs(process.argv.slice(2));
const sb = localSupabase();
const env = {
  ...process.env,
  NODE_ENV: "production",
  NEXT_PUBLIC_SUPABASE_URL: sb.apiUrl,
  NEXT_PUBLIC_SUPABASE_ANON_KEY: sb.anonKey,
  SUPABASE_SERVICE_ROLE_KEY: sb.serviceRoleKey,
  RESEND_API_KEY: "re_e2e_fake",
  RESEND_FROM: "Eventro Load <load@example.test>",
  RESEND_BASE_URL: FAKE_MAIL_URL,
  ANTHROPIC_API_KEY: "sk-ant-e2e-fake",
  ANTHROPIC_BASE_URL: FAKE_MAIL_URL,
  CRON_SECRET: "load-cron-secret",
  BILLING_ENABLED: "false",
  ROOT_DOMAIN: "load.invalid",
  VERCEL_API_TOKEN: "",
  VERCEL_PROJECT_ID: "",
  PARTNER_LEADS_ENABLED: "true",
  NEXT_TELEMETRY_DISABLED: "1",
};

const children = [];
const stop = () => {
  for (const c of children) c.kill();
  process.exit(0);
};
process.on("SIGINT", stop);
process.on("SIGTERM", stop);

const mail = spawn(process.execPath, ["e2e/fake-resend.mjs", String(MAIL_PORT)], { cwd: ROOT, env, stdio: "ignore" });
children.push(mail);

if (args.build) {
  console.log("[server] next build…");
  const b = spawnSync("npx", ["next", "build"], { cwd: ROOT, env, stdio: "inherit", shell: true });
  if (b.status !== 0) {
    console.error("[server] build nie powiódł się");
    stop();
  }
}

console.log(`[server] next start na ${APP_URL}`);
const app = spawn("npx", ["next", "start", "--port", String(APP_PORT), "--hostname", "localhost"], {
  cwd: ROOT,
  env,
  stdio: ["ignore", "inherit", "inherit"],
  shell: true,
});
children.push(app);

for (let i = 0; i < 120; i++) {
  try {
    const r = await fetch(`${APP_URL}/login`);
    if (r.status < 500) {
      console.log("[server] GOTOWY");
      break;
    }
  } catch {
    /* jeszcze startuje */
  }
  await sleep(1000);
}
