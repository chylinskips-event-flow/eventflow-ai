import { createAdminClient } from "@/lib/supabase/admin";
import { clientIpFromHeaders } from "@/lib/access-link-core";
import { consumeRateLimit, type RateLimitRule } from "@/lib/rate-limit-core";
import { envLimit } from "@/lib/registration-rate-limit";
import { getEventBySlugForRegistration, getRegistrationUnavailableReason } from "@/lib/events";
import { getPublicTicketTypes } from "@/lib/tickets";
import { hasFeature } from "@/lib/entitlements";
import { INVOICE_LIMITS, parseNip } from "@/lib/invoice-request-core";
import { getNoShowConfig } from "@/lib/no-show-core";
import { isGusBirEnabled, lookupCompanyByNip, type GusCompany } from "@/lib/gus-bir";

// „Pobierz dane z GUS” w kasie i przy zapisie: tylko dla istniejącego, publicznego wydarzenia
// z biletami płatnymi albo z danymi do faktury w formularzu zapisu (bez otwartego pośrednika do GUS), z limitem na IP i limitem dziennym.
// Wynik jest wyłącznie podpowiedzią — serwer waliduje formularz jak dotąd (parseInvoiceForm).

export const GUS_LOOKUP_SCOPE = "gus_lookup";
export const GUS_LOOKUP_MAX_PER_IP_PER_MINUTE = 10;
export const GUS_LOOKUP_DEFAULT_MAX_PER_IP_PER_DAY = 100;
export const GUS_LOOKUP_DEFAULT_MAX_PER_EVENT_PER_DAY = 500;
export const GUS_LOOKUP_DEFAULT_MAX_GLOBAL_PER_DAY = 2000;

export const GUS_MESSAGES = {
  found: "Uzupełniono dane z GUS — sprawdź je.",
  foundTooLong: "Uzupełniono dane z GUS, ale część z nich przekracza dopuszczalną długość — skróć zaznaczone pola.",
  notFound: "Nie znaleziono firmy o tym NIP-ie w rejestrze GUS.",
  unavailable: "Usługa GUS chwilowo niedostępna — wpisz dane ręcznie.",
  rateLimited: "Zbyt wiele zapytań do GUS w krótkim czasie. Odczekaj chwilę albo wpisz dane ręcznie.",
  polishOnly: "Dane z GUS można pobrać tylko dla polskiego NIP-u.",
  notAllowed: "Pobieranie danych z GUS jest niedostępne dla tego wydarzenia.",
} as const;

/** Pola formularza faktury, które GUS może wypełnić. */
export type GusCompanyField = keyof GusCompany;

/** Limity długości pól formularza (te same co w parseInvoiceForm). */
export const GUS_FIELD_LIMITS: Record<GusCompanyField, number> = {
  name: INVOICE_LIMITS.name,
  street: INVOICE_LIMITS.street,
  postal_code: INVOICE_LIMITS.postalCode,
  city: INVOICE_LIMITS.city,
};

/**
 * tone: "error" — błąd po stronie kupującego (NIP, limit), "warning" — brak danych / usługa
 * niedostępna (do wpisania ręcznie). tooLong — pola dłuższe niż limit formularza (do skrócenia).
 */
export type GusLookupState =
  | { status: "found"; company: GusCompany; message: string; tooLong: GusCompanyField[] }
  | { status: "error"; message: string; tone: "error" | "warning" };

/** "error" — limiter zawiódł (traktujemy jak odmowę: fail-closed, klucz GUS nie ma innej ochrony). */
export type GusRateLimitOutcome = "ok" | "limited" | "error";

type Deps = {
  rateLimit: (input: { windowSeconds: number; rules: RateLimitRule[] }) => Promise<GusRateLimitOutcome>;
  isEventAllowed: (slug: string) => Promise<boolean>;
  lookup: typeof lookupCompanyByNip;
  enabled: () => boolean;
};

/** Limiter zapytań do GUS (eksport dla testów). */
export async function gusLookupRateLimit(input: { windowSeconds: number; rules: RateLimitRule[] }): Promise<GusRateLimitOutcome> {
  try {
    const admin = createAdminClient();
    const decision = await consumeRateLimit((args) => admin.rpc("try_consume_rate_limit", args), {
      scope: GUS_LOOKUP_SCOPE,
      ...input,
      failClosed: true,
    });
    if (decision.allowed) return "ok";
    return decision.rule === "error" ? "error" : "limited";
  } catch {
    console.error("[gus-lookup] rate limit unavailable, fail-closed");
    return "error";
  }
}

/**
 * Kasa tego wydarzenia może sprzedawać bilety płatne (te same warunki co strona kasy) albo formularz
 * zapisu zbiera dane do faktury. Eksport dla testów.
 */
export async function defaultIsEventAllowed(slug: string): Promise<boolean> {
  const event = await getEventBySlugForRegistration(slug);
  if (!event || getRegistrationUnavailableReason(event)) return false;
  if (getNoShowConfig(event).invoiceMode !== "off") return true;
  const tickets = await getPublicTicketTypes(event.id);
  if (!tickets.some((t) => t.price > 0)) return false;
  return hasFeature(event.organization_id, "tickets_paid");
}

const defaultDeps: Deps = {
  rateLimit: gusLookupRateLimit,
  isEventAllowed: defaultIsEventAllowed,
  lookup: lookupCompanyByNip,
  enabled: () => isGusBirEnabled(),
};

/**
 * Kolejność: NIP (suma kontrolna, bez zapytania przy błędzie) → wydarzenie → limit minutowy IP
 * (także dla wyników z pamięci — utrudnia przeszukiwanie rejestru) → pamięć → limit dzienny
 * (tylko przed faktycznym zapytaniem do GUS) → GUS.
 */
export async function lookupInvoiceCompany(
  input: { slug: unknown; nip: unknown; headers: Pick<Headers, "get"> },
  deps: Deps = defaultDeps,
): Promise<GusLookupState> {
  const fail = (message: string, tone: "error" | "warning"): GusLookupState => ({ status: "error", message, tone });
  if (!deps.enabled()) return fail(GUS_MESSAGES.unavailable, "warning");
  if (typeof input.slug !== "string" || !input.slug || input.slug.length > 200 || typeof input.nip !== "string") {
    return fail(GUS_MESSAGES.notAllowed, "warning");
  }
  const parsed = parseNip(input.nip.slice(0, 40));
  if (!parsed.ok) return fail(parsed.message, "error");
  if (parsed.kind !== "pl") return fail(GUS_MESSAGES.polishOnly, "error");
  const nip = parsed.value;

  if (!(await deps.isEventAllowed(input.slug))) return fail(GUS_MESSAGES.notAllowed, "warning");

  const ip = clientIpFromHeaders(input.headers);
  // "unknown" = brak nagłówków (lokalnie) — bez wspólnego kubełka dla wszystkich; zostaje limit dzienny.
  if (ip !== "unknown") {
    const outcome = await deps.rateLimit({
      windowSeconds: 60,
      rules: [{ name: "ip_minute", value: ip, limit: GUS_LOOKUP_MAX_PER_IP_PER_MINUTE }],
    });
    if (outcome === "limited") return fail(GUS_MESSAGES.rateLimited, "error");
    if (outcome !== "ok") return fail(GUS_MESSAGES.unavailable, "warning");
  }

  const result = await deps.lookup(nip, {
    beforeRemoteCall: async () => {
      const rules: RateLimitRule[] = [
        { name: "global_day", value: "all", limit: envLimit("GUS_LOOKUP_DAILY_LIMIT", GUS_LOOKUP_DEFAULT_MAX_GLOBAL_PER_DAY) },
        { name: "event_day", value: input.slug as string, limit: GUS_LOOKUP_DEFAULT_MAX_PER_EVENT_PER_DAY },
      ];
      if (ip !== "unknown") rules.push({ name: "ip_day", value: ip, limit: GUS_LOOKUP_DEFAULT_MAX_PER_IP_PER_DAY });
      // Wyczerpany limit dzienny albo awaria limitera → „chwilowo niedostępna” (to nie wina kupującego).
      return (await deps.rateLimit({ windowSeconds: 24 * 3600, rules })) === "ok";
    },
  });

  switch (result.status) {
    case "found": {
      const tooLong = (Object.keys(GUS_FIELD_LIMITS) as GusCompanyField[]).filter(
        (f) => result.company[f].length > GUS_FIELD_LIMITS[f],
      );
      return {
        status: "found",
        company: result.company,
        message: tooLong.length > 0 ? GUS_MESSAGES.foundTooLong : GUS_MESSAGES.found,
        tooLong,
      };
    }
    case "not_found":
      return fail(GUS_MESSAGES.notFound, "warning");
    default:
      return fail(GUS_MESSAGES.unavailable, "warning");
  }
}
