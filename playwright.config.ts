import { defineConfig } from "@playwright/test";
import { APP_PORT, APP_URL, E2E_P24_ENCRYPTION_KEY, FAKE_RESEND_URL, MAIL_PORT, localSupabase } from "./e2e/env";

// Testy end-to-end na lokalnym Supabase (Docker) i lokalnym serwerze Next.
// Uruchomienie: npm run e2e (reset lokalnej bazy + testy). Wymaga: npx supabase start.
const sb = localSupabase();

export default defineConfig({
  testDir: "e2e/tests",
  fullyParallel: false,
  workers: 1,
  timeout: 90_000,
  expect: { timeout: 15_000 },
  reporter: [["list"], ["html", { outputFolder: "e2e/report", open: "never" }]],
  globalSetup: "./e2e/global-setup.ts",
  use: {
    baseURL: APP_URL,
    channel: "chrome",
    locale: "pl-PL",
    timezoneId: "Europe/Warsaw",
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
  },
  webServer: [
    {
      command: `node e2e/fake-resend.mjs ${MAIL_PORT}`,
      url: `${FAKE_RESEND_URL}/__health`,
      reuseExistingServer: false,
    },
    {
      // Build produkcyjny, nie next dev: testy widzą to samo co produkcja — proxy (src/proxy.ts)
      // z przekierowaniami i blokadami, cache danych i zoptymalizowany bundel.
      // Cache danych Next (publiczne strony wydarzenia) czyścimy przy starcie: reset lokalnej bazy tworzy
      // wydarzenia pod tymi samymi adresami z nowymi id, a stary wpis z dysku byłby podany jeszcze raz.
      command: `node e2e/clear-next-cache.mjs && npx next build && npx next start --port ${APP_PORT} --hostname localhost`,
      url: `${APP_URL}/login`,
      timeout: 420_000,
      reuseExistingServer: false,
      // Każda zmienna z .env.local jest tu nadpisana niepustą wartością lokalną
      // (Next nie nadpisuje zmiennych ustawionych w procesie, ale zastępuje puste).
      env: {
        NEXT_PUBLIC_SUPABASE_URL: sb.apiUrl,
        NEXT_PUBLIC_SUPABASE_ANON_KEY: sb.anonKey,
        SUPABASE_SERVICE_ROLE_KEY: sb.serviceRoleKey,
        RESEND_API_KEY: "re_e2e_fake",
        RESEND_FROM: "Eventro E2E <e2e@example.test>",
        RESEND_BASE_URL: FAKE_RESEND_URL,
        // Model AI: atrapa na tym samym serwerze co maile (asystent organizatora, dopasowania).
        ANTHROPIC_API_KEY: "sk-ant-e2e-fake",
        ANTHROPIC_BASE_URL: FAKE_RESEND_URL,
        CRON_SECRET: "e2e-cron-secret",
        BILLING_ENABLED: "false",
        // Bez NEXT_PUBLIC_ROOT_DOMAIN linki w mailach budują się z adresu lokalnego serwera.
        ROOT_DOMAIN: "e2e.invalid",
        VERCEL_API_TOKEN: "",
        VERCEL_PROJECT_ID: "",
        PARTNER_LEADS_ENABLED: "true",
        // Przelewy24 w trybie sandbox → atrapa bramki na serwerze atrapy maili (tylko adres lokalny,
        // patrz getP24BaseUrl). Stały klucz szyfrowania: test zapisuje konfigurację płatności sam.
        P24_BASE_URL: FAKE_RESEND_URL,
        P24_ENCRYPTION_KEY: E2E_P24_ENCRYPTION_KEY,
        // „Pobierz dane z GUS” → atrapa API BIR1.1 na tym samym serwerze. Adres lokalny działa tylko
        // z publicznym kluczem testowym GUS (patrz getGusBirConfig) — prawdziwy klucz nie wyjdzie poza GUS.
        GUS_BIR_KEY: "abcde12345abcde12345",
        GUS_BIR_URL: `${FAKE_RESEND_URL}/wsBIR/UslugaBIRzewnPubl.svc`,
        // Przyciski logowania przez Google / Microsoft (lokalny Supabase nie ma dostawców — test
        // sprawdza tylko przekierowanie do autoryzacji).
        AUTH_OAUTH_PROVIDERS: "google,azure",
      },
    },
  ],
});
