import { createAdminClient } from "@/lib/supabase/admin";
import { clientIpFromHeaders, normalizeEmail } from "@/lib/access-link-core";
import { consumeRateLimit, type RateLimitRule } from "@/lib/rate-limit-core";

// Limit prób rejestracji: formularz rejestracji (też osadzony), bilet darmowy i płatny.
// Jeden zakres dla wszystkich ścieżek — przeskakiwanie między formularzami nie zwiększa limitu.

export const REGISTRATION_RATE_LIMIT_SCOPE = "registration";
export const REGISTRATION_WINDOW_MINUTES = 10;
export const REGISTRATION_MAX_PER_EMAIL_PER_EVENT = 5;
/** Ochrona cudzej skrzynki: zapisywanie ofiary na wiele wydarzeń (każdy zapis = mail z QR). */
export const REGISTRATION_MAX_PER_EMAIL_GLOBAL = 20;
/**
 * Sala na kilkaset osób za jednym NAT-em (Wi-Fi obiektu) i QR na ekranie: 300 prób w 10 min z jednego IP
 * na wydarzenie (~30 na minutę). Bota z jednego adresu i tak zatrzymuje to wcześnie, a limit na e-mail
 * chroni każdy adres. Większe wydarzenia: zmienne env (bez migracji).
 */
export const REGISTRATION_DEFAULT_MAX_PER_IP_PER_EVENT = 300;
export const REGISTRATION_DEFAULT_MAX_PER_IP_GLOBAL = 600;

export const REGISTRATION_RATE_LIMITED_MESSAGE =
  "Zbyt wiele prób rejestracji w krótkim czasie. Odczekaj kilka minut i spróbuj ponownie.";

const RETENTION_HOURS = 24;

/** Dodatnia liczba całkowita z env; cokolwiek innego → wartość domyślna. */
export function envLimit(name: string, fallback: number): number {
  const raw = process.env[name]?.trim();
  if (!raw || !/^\d+$/.test(raw)) return fallback;
  const value = Number(raw);
  return Number.isSafeInteger(value) && value > 0 ? value : fallback;
}

/** Limity IP (nadpisywane przez env — loadtest na stagingu z jednego IP, bardzo duże wydarzenie). */
export function registrationIpLimits(): { perEvent: number; global: number } {
  return {
    perEvent: envLimit("REGISTRATION_RATE_LIMIT_IP_PER_EVENT", REGISTRATION_DEFAULT_MAX_PER_IP_PER_EVENT),
    global: envLimit("REGISTRATION_RATE_LIMIT_IP_GLOBAL", REGISTRATION_DEFAULT_MAX_PER_IP_GLOBAL),
  };
}

export function registrationRateLimitRules(p: {
  eventId: string;
  email: string;
  headers: Pick<Headers, "get">;
}): RateLimitRule[] {
  const email = normalizeEmail(p.email) ?? p.email.trim().toLowerCase();
  const ip = clientIpFromHeaders(p.headers);
  const rules: RateLimitRule[] = [
    { name: "email_event", value: `${p.eventId}:${email}`, limit: REGISTRATION_MAX_PER_EMAIL_PER_EVENT },
    { name: "email_global", value: email, limit: REGISTRATION_MAX_PER_EMAIL_GLOBAL },
  ];
  // "unknown" = brak nagłówków (lokalnie). Nie wrzucamy wszystkich do jednego wspólnego kubełka.
  if (ip !== "unknown") {
    const ipLimits = registrationIpLimits();
    rules.push(
      { name: "ip_event", value: `${p.eventId}:${ip}`, limit: ipLimits.perEvent },
      { name: "ip_global", value: ip, limit: ipLimits.global },
    );
  }
  return rules;
}

/**
 * true = można kontynuować rejestrację. Wołać po walidacji formularza i dostępności wydarzenia,
 * a przed sprawdzeniem duplikatu, zapisem, rezerwacją puli, P24 i mailem (ta sama odpowiedź
 * dla adresu nowego i zarejestrowanego — bez wyroczni). Błąd limitera nie blokuje (fail-open).
 */
export async function checkRegistrationRateLimit(p: {
  eventId: string;
  email: string;
  headers: Pick<Headers, "get">;
}): Promise<boolean> {
  const admin = createAdminClient();
  const decision = await consumeRateLimit((args) => admin.rpc("try_consume_rate_limit", args), {
    scope: REGISTRATION_RATE_LIMIT_SCOPE,
    windowSeconds: REGISTRATION_WINDOW_MINUTES * 60,
    rules: registrationRateLimitRules(p),
  });
  return decision.allowed;
}

/** Sprzątanie w cronie: wpisy starsze niż doba (okno to 10 min). Brak tabeli (migracja niewgrana) → ostrzeżenie. */
export async function purgeOldRateLimitHits(): Promise<void> {
  const cutoff = new Date(Date.now() - RETENTION_HOURS * 3600_000).toISOString();
  const { error } = await createAdminClient().from("rate_limit_hits").delete().lt("created_at", cutoff);
  if (!error) return;
  if (error.code === "42P01" || error.code === "PGRST205") {
    console.warn(`[rate-limit] purge skipped: table missing (${error.code})`);
    return;
  }
  console.error(`[rate-limit] purge failed (${error.code ?? "unknown"})`);
}
