import { createHash, randomUUID } from "node:crypto";

// „Wejdź ponownie” — uczestnik prosi o link do swojego panelu na adres podany przy rejestracji.
// Logika bez zależności od Next/Supabase (wstrzykiwane), żeby dało się ją przetestować.
//
// Zasady bezpieczeństwa:
// • odpowiedź jest IDENTYCZNA dla adresu zarejestrowanego i niezarejestrowanego — wyszukanie
//   uczestnika i wysyłka dzieją się dopiero po odpowiedzi (schedule → after()), więc różnicy
//   nie widać ani w treści, ani w czasie odpowiedzi;
// • limit żądań na e-mail i na IP liczony dla KAŻDEGO żądania (także dla nieznanych adresów);
// • link trafia wyłącznie do zatwierdzonego uczestnika TEGO wydarzenia, na adres z rejestracji.

export const ACCESS_LINK_WINDOW_MINUTES = 15;
// Limit na adres e-mail chroni każdą skrzynkę przed zalewem maili i przed zgadywaniem adresów.
export const ACCESS_LINK_MAX_PER_EMAIL = 3;
// Limit na IP jest celowo wysoki: na sali konferencyjnej kilkaset osób (~500) wychodzi do
// internetu przez jedno Wi-Fi z NAT-em, czyli z jednego adresu IP. Dawne 10 prób na 15 min
// blokowało całą salę po kilku osobach. Z formularza korzystają tylko osoby bez sesji
// (zgubione ciasteczko, inny telefon), więc 150 w oknie 15 min wystarcza dla takiej sali,
// a nadal hamuje masowe odpytywanie z jednego adresu. Każdy adres e-mail i tak ma własny limit
// (wyżej). Funkcja SQL przyjmuje limit jako parametr (p_max_ip) — bez migracji.
export const ACCESS_LINK_MAX_PER_IP = 150;
// Wiersze limitu starsze niż doba są zbędne — usuwa je codzienny cron (purgeOldAccessLinkRequests),
// nie żądanie uczestnika (DELETE przy każdej prośbie blokował wiersze przy fali powrotów na sali).
export const ACCESS_LINK_RETENTION_HOURS = 24;

export const ACCESS_LINK_SENT_MESSAGE =
  "Jeśli ten adres jest zarejestrowany na to wydarzenie, wysłaliśmy na niego link.";
export const ACCESS_LINK_RATE_LIMITED_MESSAGE =
  "Zbyt wiele prób. Spróbuj ponownie za kilkanaście minut.";
export const ACCESS_LINK_UNAVAILABLE_MESSAGE =
  "Wysyłanie linków dla tego wydarzenia jest teraz niedostępne.";

export const ACCESS_LINK_INVALID_EMAIL_MESSAGE = "Podaj poprawny adres e-mail.";
export const ACCESS_LINK_ERROR_MESSAGE = "Nie udało się wysłać prośby. Spróbuj ponownie za chwilę.";

export type AccessLinkState = {
  status: "idle" | "sent" | "invalid" | "rate_limited" | "unavailable" | "error";
  message?: string;
};

export type AccessLinkEvent = {
  id: string;
  name: string;
  slug: string;
  status: string;
  timezone?: string | null;
  primary_color?: string | null;
  logo_url?: string | null;
};
export type AccessLinkAttendee = {
  first_name: string | null;
  last_name: string | null;
  email: string;
  qr_code_token: string;
  created_at: string;
};

export type AccessLinkDeps = {
  findEvent: (slug: string) => Promise<AccessLinkEvent | null>;
  isSuspended: (slug: string) => Promise<boolean>;
  /**
   * Sprawdza limit i zapisuje prośbę ATOMOWO (jedna operacja w bazie) — równoległe prośby
   * nie mogą razem przekroczyć limitu. true = zapisano; false = limit wyczerpany.
   */
  tryRecord: (p: {
    eventId: string;
    emailHash: string;
    ipHash: string;
    since: Date;
    maxPerEmail: number;
    maxPerIp: number;
  }) => Promise<boolean>;
  /** Wszyscy zatwierdzeni uczestnicy tego wydarzenia z danym adresem (od najstarszej rejestracji). */
  findApprovedAttendees: (eventId: string, email: string) => Promise<AccessLinkAttendee[]>;
  /** Jeden mail na prośbę — przy kilku rekordach z listą linków. */
  sendLinks: (p: { attendees: AccessLinkAttendee[]; event: AccessLinkEvent }) => Promise<void>;
  /** Uruchamia zadanie po wysłaniu odpowiedzi (w aplikacji: after() z next/server). */
  schedule: (task: () => Promise<void>) => void;
  now: () => Date;
};

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function normalizeEmail(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const email = raw.trim().toLowerCase();
  if (email.length > 254 || !EMAIL_PATTERN.test(email)) return null;
  return email;
}

export function hashForRateLimit(kind: "email" | "ip", value: string): string {
  return createHash("sha256").update(`eventro-access-link:${kind}:${value}`).digest("hex");
}

/** Pierwszy niepusty wpis nagłówka (lista rozdzielona przecinkami). */
function firstHeaderValue(headers: Pick<Headers, "get">, name: string): string | null {
  return headers.get(name)?.split(",")[0]?.trim() || null;
}

/**
 * Adres IP klienta do limitów i statystyk. Kolejność: x-vercel-forwarded-for (ustawia go platforma,
 * klient go nie podrobi), x-real-ip, pierwszy wpis x-forwarded-for (za innym proxy pierwszy wpis
 * może pochodzić od klienta — dlatego na końcu). Brak nagłówków → „unknown” — wtedy limity IP
 * nie łączą wszystkich w jeden wspólny kubełek, działa tylko limit na e-mail.
 */
export function clientIpFromHeaders(headers: Pick<Headers, "get">): string {
  return (
    firstHeaderValue(headers, "x-vercel-forwarded-for") ||
    firstHeaderValue(headers, "x-real-ip") ||
    firstHeaderValue(headers, "x-forwarded-for") ||
    "unknown"
  );
}

/**
 * Skrót IP do limitu. Nieznany adres (brak nagłówków) dostaje skrót unikalny dla żądania —
 * inaczej wszyscy bez nagłówków trafialiby do jednego kubełka i wyczerpali limit IP razem.
 * Wtedy działa tylko limit na e-mail (jak w registration-rate-limit.ts).
 */
export function accessLinkIpHash(ip: string): string {
  return ip === "unknown" ? hashForRateLimit("ip", `unknown:${randomUUID()}`) : hashForRateLimit("ip", ip);
}

/** Szkic nie ma publicznej strony — formularz nie działa. Po evencie uczestnicy zachowują dostęp. */
export function isAccessLinkAvailable(event: Pick<AccessLinkEvent, "status"> | null): boolean {
  return event !== null && event.status !== "draft";
}

/** Do logów tylko kod/nazwa błędu — bez treści zapytania (adresy e-mail). */
function errorCode(error: unknown): string {
  if (error && typeof error === "object") {
    const e = error as { code?: unknown; name?: unknown };
    if (typeof e.code === "string" && e.code) return e.code;
    if (typeof e.name === "string" && e.name) return e.name;
  }
  return "unknown";
}

export async function requestAccessLinkCore(
  deps: AccessLinkDeps,
  input: { slug: string; email: unknown; ip: string },
): Promise<AccessLinkState> {
  const email = normalizeEmail(input.email);
  if (!email) return { status: "invalid", message: ACCESS_LINK_INVALID_EMAIL_MESSAGE };

  // Błąd odczytu wydarzenia (chwilowa awaria bazy) to nie „wysyłanie niedostępne” —
  // uczestnik dostaje komunikat „spróbuj za chwilę”, a nie sugestię, że formularz nie działa.
  let event: AccessLinkEvent | null;
  let suspended: boolean;
  try {
    event = await deps.findEvent(input.slug);
    suspended = isAccessLinkAvailable(event) ? await deps.isSuspended(input.slug) : false;
  } catch (error) {
    console.error("[access-link] event lookup failed:", errorCode(error));
    return { status: "error", message: ACCESS_LINK_ERROR_MESSAGE };
  }
  if (!isAccessLinkAvailable(event) || suspended) {
    return { status: "unavailable", message: ACCESS_LINK_UNAVAILABLE_MESSAGE };
  }
  const ev = event as AccessLinkEvent;

  const emailHash = hashForRateLimit("email", email);
  const ipHash = accessLinkIpHash(input.ip);
  const now = deps.now().getTime();

  try {
    const recorded = await deps.tryRecord({
      eventId: ev.id,
      emailHash,
      ipHash,
      since: new Date(now - ACCESS_LINK_WINDOW_MINUTES * 60_000),
      maxPerEmail: ACCESS_LINK_MAX_PER_EMAIL,
      maxPerIp: ACCESS_LINK_MAX_PER_IP,
    });
    if (!recorded) {
      return { status: "rate_limited", message: ACCESS_LINK_RATE_LIMITED_MESSAGE };
    }
  } catch (error) {
    // Bez działającego limitu nie wysyłamy (np. brak tabeli przed migracją) — głośno w logach.
    console.error("[access-link] rate limit storage failed:", errorCode(error));
    return { status: "error", message: ACCESS_LINK_ERROR_MESSAGE };
  }

  deps.schedule(async () => {
    try {
      const attendees = await deps.findApprovedAttendees(ev.id, email);
      if (attendees.length > 0) await deps.sendLinks({ attendees, event: ev });
    } catch (error) {
      console.error("[access-link] lookup/send failed:", errorCode(error));
    }
  });

  return { status: "sent", message: ACCESS_LINK_SENT_MESSAGE };
}
