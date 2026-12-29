import { describe, it, expect, vi, beforeEach } from "vitest";

// Ponowna rejestracja na ten sam adres w tym samym wydarzeniu: bez nowego rekordu, link do panelu.

type Row = { id: string; event_id: string; email: string; status: string; created_at?: string };
type EventRow = { id: string; slug: string; requires_approval: boolean; status: string; registration_open: boolean; deleted_at: string | null };
type OutboxRow = { id: string; attendee_id: string; kind: string; status: string };
const db = {
  attendees: [] as Row[],
  events: [] as EventRow[],
  ticket_types: [] as { event_id: string; enabled: boolean }[],
  email_outbox: [] as OutboxRow[],
};
const inserted: Row[] = [];
// Symulacja wyścigu: równoległa rejestracja tego samego adresu zapisała się między sprawdzeniem
// duplikatu a naszym insertem — baza odrzuca insert (23505 na indeksie aktywnego adresu).
const race = { winner: null as Row | null };
const UNIQUE_EMAIL_ERROR = {
  code: "23505",
  message: 'duplicate key value violates unique constraint "attendees_event_email_active_key"',
  details: "Key (event_id, lower(btrim(email)))=(ev1, ania@example.com) already exists.",
};
// Maile idą przez kolejkę (queueAttendeeEmail) — „wysłany” = zakolejkowany danego rodzaju.
type QueuedJob = { kind: string; eventId: string; attendeeId: string; to: string; templateType?: string };
const mail = {
  confirmation: vi.fn(async (_job: QueuedJob) => {}),
  pending: vi.fn(async (_job: QueuedJob) => {}),
};
const cookieSets: string[] = [];
type AccessLinkStatus = "sent" | "rate_limited" | "unavailable" | "invalid" | "error";
const requestAccessLinkForEmail = vi.fn<(p: { slug: string; email: unknown }) => Promise<{ status: AccessLinkStatus }>>(
  async () => ({ status: "sent" }),
);
// Chwilowa awaria bazy: odczyt z tej tabeli zwraca błąd (jak przekroczony czas zapytania).
const failing = { table: null as string | null };
const DB_TIMEOUT = { code: "57014", message: "canceling statement due to statement timeout" };
// Odczyt kolejki maili kończy się tym błędem (np. brak tabeli przed migracją).
const outbox = { error: null as { code: string; message: string } | null };

function unescapeLike(pattern: string) {
  return pattern.replace(/\\(.)/g, "$1");
}

vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    from: (table: "attendees" | "events" | "ticket_types" | "email_outbox") => {
      const filters: ((r: Record<string, unknown>) => boolean)[] = [];
      let insertRow: Row | null = null;
      let insertError: typeof UNIQUE_EMAIL_ERROR | null = null;
      const rows = () => (db[table] as Record<string, unknown>[]).filter((r) => filters.every((f) => f(r)));
      const b = {
        select: () => b,
        limit: () => b,
        eq: (col: string, val: unknown) => (filters.push((r) => r[col] === val), b),
        in: (col: string, vals: unknown[]) => (filters.push((r) => vals.includes(r[col])), b),
        is: (col: string, val: unknown) => (filters.push((r) => (r[col] ?? null) === val), b),
        ilike: (col: string, pattern: string) => (
          filters.push((r) => String(r[col]).toLowerCase() === unescapeLike(pattern).toLowerCase()), b
        ),
        maybeSingle: async () =>
          table === "email_outbox" && outbox.error
            ? { data: null, error: outbox.error }
            : failing.table === table
              ? { data: null, error: DB_TIMEOUT }
              : { data: rows()[0] ?? null, error: null },
        single: async () => ({
          data: insertRow ? { id: insertRow.id, qr_code_token: "qr-new", check_in_token: "ci-new" } : null,
          error: insertError,
        }),
        insert: (row: Omit<Row, "id">) => {
          if (race.winner) {
            db.attendees.push(race.winner);
            insertError = UNIQUE_EMAIL_ERROR;
            return b;
          }
          insertRow = { id: `a${inserted.length + 1}`, ...row };
          inserted.push(insertRow);
          db.attendees.push(insertRow);
          return b;
        },
        then: (resolve: (v: { count: number | null; data: unknown; error: unknown }) => unknown) =>
          resolve(
            failing.table === table
              ? { count: null, data: null, error: DB_TIMEOUT }
              : { count: rows().length, data: rows(), error: null },
          ),
      };
      return b;
    },
  }),
}));
vi.mock("@/lib/access-link", () => ({
  escapeLike: (v: string) => v.replace(/[\\%_]/g, (c) => "\\" + c),
  requestAccessLinkForEmail: (p: { slug: string; email: unknown }) => requestAccessLinkForEmail(p),
}));
vi.mock("next/headers", () => ({
  headers: async () => new Headers({ "x-forwarded-for": "1.2.3.4", origin: "https://eventro.pl" }),
  cookies: async () => ({ has: () => false, set: (name: string) => void cookieSets.push(name) }),
}));
vi.mock("next/navigation", () => ({
  redirect: (url: string) => {
    throw Object.assign(new Error("NEXT_REDIRECT"), { url });
  },
}));
vi.mock("@/lib/email/outbox", () => ({
  queueAttendeeEmail: (job: QueuedJob) =>
    job.kind === "attendee_pending" ? mail.pending(job) : mail.confirmation(job),
}));
vi.mock("@/lib/entitlements", () => ({ ATTENDEE_LIMIT_MESSAGE: "limit", isAttendeeLimitReached: async () => false }));
// Limit prób rejestracji: domyślnie przepuszcza; w testach limitu zwraca false.
type RateLimitArgs = { eventId: string; email: string; headers: Pick<Headers, "get"> };
const rateLimitCheck = vi.fn(async (_p: RateLimitArgs) => true);
vi.mock("@/lib/registration-rate-limit", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/registration-rate-limit")>()),
  checkRegistrationRateLimit: (p: RateLimitArgs) => rateLimitCheck(p),
}));

const { registerAttendee } = await import("../actions");
const {
  DUPLICATE_REGISTRATION_MESSAGE,
  DUPLICATE_PENDING_REGISTRATION_MESSAGE,
  DUPLICATE_REGISTRATION_RATE_LIMITED_MESSAGE,
  DUPLICATE_REGISTRATION_ERROR_MESSAGE,
  RECENT_REGISTRATION_MS,
  isRecentRegistration,
} = await import("@/lib/duplicate-registration");
const { TRANSIENT_MESSAGE } = await import("@/lib/db-errors");
const { REGISTRATION_RATE_LIMITED_MESSAGE } = await import("@/lib/registration-rate-limit");

function form(email: string, extra: Record<string, string> = {}) {
  const fd = new FormData();
  fd.set("first_name", "Ania");
  fd.set("last_name", "Nowak");
  fd.set("email", email);
  fd.set("gdpr_consent", "on");
  for (const [k, v] of Object.entries(extra)) fd.set(k, v);
  return fd;
}

async function register(eventId: string, slug: string, email: string, extra: Record<string, string> = {}) {
  try {
    return await registerAttendee(eventId, slug, { status: "idle" }, form(email, extra));
  } catch (e) {
    if ((e as Error).message === "NEXT_REDIRECT") return { status: "redirect" as const };
    throw e;
  }
}

beforeEach(() => {
  db.events = [
    { id: "ev1", slug: "expo", requires_approval: false, status: "published", registration_open: true, deleted_at: null },
    { id: "ev2", slug: "inne", requires_approval: false, status: "live", registration_open: true, deleted_at: null },
  ];
  db.attendees = [{ id: "a0", event_id: "ev1", email: "ania@example.com", status: "approved" }];
  db.ticket_types = [];
  db.email_outbox = [];
  outbox.error = null;
  inserted.length = 0;
  race.winner = null;
  failing.table = null;
  cookieSets.length = 0;
  mail.confirmation.mockClear();
  mail.pending.mockClear();
  requestAccessLinkForEmail.mockClear();
  rateLimitCheck.mockReset();
  rateLimitCheck.mockImplementation(async () => true);
});

describe("rejestracja — duplikaty adresu w jednym wydarzeniu", () => {
  it("ten sam adres: nie tworzy rekordu, wysyła link do panelu i pokazuje komunikat", async () => {
    const res = await register("ev1", "expo", "ania@example.com");
    expect(res).toEqual({ status: "already_registered", message: DUPLICATE_REGISTRATION_MESSAGE });
    expect(inserted).toHaveLength(0);
    expect(requestAccessLinkForEmail).toHaveBeenCalledTimes(1);
    expect(requestAccessLinkForEmail.mock.calls[0][0]).toMatchObject({ slug: "expo" });
  });

  it("wielkość liter i spacje nie omijają blokady", async () => {
    const res = await register("ev1", "expo", "  ANIA@Example.COM  ");
    expect(res.status).toBe("already_registered");
    expect(inserted).toHaveLength(0);
  });

  it("uczestnik oczekujący też blokuje ponowną rejestrację — komunikat o oczekiwaniu, bez obietnicy linku", async () => {
    db.attendees = [{ id: "a0", event_id: "ev1", email: "ania@example.com", status: "pending" }];
    expect(await register("ev1", "expo", "ania@example.com")).toEqual({
      status: "already_registered",
      message: DUPLICATE_PENDING_REGISTRATION_MESSAGE,
    });
    expect(DUPLICATE_PENDING_REGISTRATION_MESSAGE).not.toMatch(/Wysłaliśmy/);
    expect(inserted).toHaveLength(0);
    expect(requestAccessLinkForEmail).not.toHaveBeenCalled();
  });

  it("zatwierdzony i oczekujący rekord na ten sam adres: link do panelu (zatwierdzonego)", async () => {
    db.attendees = [
      { id: "a0", event_id: "ev1", email: "ania@example.com", status: "pending" },
      { id: "a1", event_id: "ev1", email: "Ania@example.com", status: "approved" },
    ];
    expect(await register("ev1", "expo", "ania@example.com")).toEqual({
      status: "already_registered",
      message: DUPLICATE_REGISTRATION_MESSAGE,
    });
    expect(requestAccessLinkForEmail).toHaveBeenCalledTimes(1);
  });

  it("odrzucony uczestnik może zarejestrować się ponownie (jak dotąd)", async () => {
    db.attendees = [{ id: "a0", event_id: "ev1", email: "ania@example.com", status: "rejected" }];
    expect((await register("ev1", "expo", "ania@example.com")).status).toBe("redirect");
    expect(inserted).toHaveLength(1);
  });

  it("inny adres: tworzy rekord normalnie, bez linku", async () => {
    expect((await register("ev1", "expo", "jan@example.com")).status).toBe("redirect");
    expect(inserted).toHaveLength(1);
    expect(requestAccessLinkForEmail).not.toHaveBeenCalled();
  });

  it("nowa rejestracja: potwierdzenie zakolejkowane dla nowego uczestnika, cookie i przekierowanie", async () => {
    expect((await register("ev1", "expo", "jan@example.com")).status).toBe("redirect");
    expect(mail.confirmation).toHaveBeenCalledTimes(1);
    expect(mail.confirmation.mock.calls[0][0]).toMatchObject({
      kind: "attendee_confirmation",
      eventId: "ev1",
      attendeeId: inserted[0].id,
      to: "jan@example.com",
      templateType: "registration_confirmed",
    });
    expect(mail.pending).not.toHaveBeenCalled();
    expect(cookieSets).toHaveLength(1);
  });

  it("wydarzenie z zatwierdzaniem: zakolejkowany mail o oczekiwaniu, bez potwierdzenia z QR", async () => {
    db.events[0].requires_approval = true;
    expect((await register("ev1", "expo", "jan@example.com")).status).toBe("redirect");
    expect(mail.pending).toHaveBeenCalledTimes(1);
    expect(mail.pending.mock.calls[0][0]).toMatchObject({ kind: "attendee_pending", attendeeId: inserted[0].id });
    expect(mail.confirmation).not.toHaveBeenCalled();
    expect(cookieSets).toHaveLength(1);
  });

  it("ten sam adres w INNYM wydarzeniu: rejestruje normalnie", async () => {
    expect((await register("ev2", "inne", "ania@example.com")).status).toBe("redirect");
    expect(inserted).toHaveLength(1);
    expect(inserted[0].event_id).toBe("ev2");
  });

  it("symbole % i _ w adresie nie działają jak wieloznaczne", async () => {
    db.attendees = [{ id: "a0", event_id: "ev1", email: "a_b@example.com", status: "approved" }];
    expect((await register("ev1", "expo", "a%b@example.com")).status).toBe("redirect");
    expect(inserted).toHaveLength(1);
  });
});

describe("rejestracja — duplikat, gdy link NIE został wysłany", () => {
  it("limit „Wejdź ponownie” wyczerpany: uczciwy komunikat, bez „Wysłaliśmy”", async () => {
    requestAccessLinkForEmail.mockResolvedValueOnce({ status: "rate_limited" });
    const res = await register("ev1", "expo", "ania@example.com");
    expect(res).toEqual({ status: "already_registered", message: DUPLICATE_REGISTRATION_RATE_LIMITED_MESSAGE });
    expect(JSON.stringify(res)).not.toMatch(/Wysłaliśmy/);
    expect(JSON.stringify(res)).toMatch(/Wejdź ponownie/);
    expect(inserted).toHaveLength(0);
  });

  it.each(["unavailable", "invalid", "error"] as const)(
    "status %s: komunikat o błędzie wysyłki, bez „Wysłaliśmy”",
    async (status) => {
      requestAccessLinkForEmail.mockResolvedValueOnce({ status });
      const res = await register("ev1", "expo", "ania@example.com");
      expect(res).toEqual({ status: "already_registered", message: DUPLICATE_REGISTRATION_ERROR_MESSAGE });
      expect(JSON.stringify(res)).not.toMatch(/Wysłaliśmy/);
      expect(inserted).toHaveLength(0);
    },
  );

  it("„Wysłaliśmy” tylko przy faktycznie przyjętej prośbie (sent)", async () => {
    for (const msg of [DUPLICATE_REGISTRATION_RATE_LIMITED_MESSAGE, DUPLICATE_REGISTRATION_ERROR_MESSAGE]) {
      expect(msg).not.toMatch(/Wysłaliśmy/);
    }
    expect(DUPLICATE_REGISTRATION_MESSAGE).toMatch(/Wysłaliśmy/);
  });
});

describe("rejestracja — chwilowa awaria bazy", () => {
  it("błąd odczytu wydarzenia: komunikat „spróbuj za chwilę”, nie „nie udało się” ani wyjątek", async () => {
    failing.table = "events";
    const errorLog = vi.spyOn(console, "error").mockImplementation(() => {});
    const res = await register("ev1", "expo", "jan@example.com");
    expect(res).toEqual({ status: "error", message: TRANSIENT_MESSAGE, retryable: true });
    expect(inserted).toHaveLength(0);
    expect(cookieSets).toHaveLength(0);
    expect(JSON.stringify(errorLog.mock.calls)).not.toContain("jan@example.com");
    errorLog.mockRestore();
  });

  it("błąd sprawdzenia biletów: bez rejestracji z pominięciem płatności, komunikat przejściowy", async () => {
    failing.table = "ticket_types";
    const errorLog = vi.spyOn(console, "error").mockImplementation(() => {});
    const res = await register("ev1", "expo", "jan@example.com");
    expect(res).toEqual({ status: "error", message: TRANSIENT_MESSAGE, retryable: true });
    expect(inserted).toHaveLength(0);
    errorLog.mockRestore();
  });

  it("nieistniejące wydarzenie przy sprawnej bazie: dotychczasowy komunikat (bez zmian)", async () => {
    expect(await register("brak", "brak", "jan@example.com")).toEqual({
      status: "error",
      message: "Nie udało się zarejestrować. Spróbuj ponownie.",
    });
  });
});

describe("rejestracja — równoległe zgłoszenia tego samego adresu (unikalny indeks w bazie)", () => {
  it("insert odrzucony 23505: komunikat o duplikacie, link do panelu, bez maila i bez cookie", async () => {
    db.attendees = [];
    race.winner = { id: "a-race", event_id: "ev1", email: "ania@example.com", status: "approved" };
    const errorLog = vi.spyOn(console, "error").mockImplementation(() => {});
    const res = await register("ev1", "expo", "ania@example.com");
    expect(res).toEqual({ status: "already_registered", message: DUPLICATE_REGISTRATION_MESSAGE });
    expect(inserted).toHaveLength(0);
    expect(requestAccessLinkForEmail).toHaveBeenCalledTimes(1);
    expect(mail.confirmation).not.toHaveBeenCalled();
    expect(mail.pending).not.toHaveBeenCalled();
    expect(cookieSets).toHaveLength(0);
    // Szczegóły błędu zawierają adres e-mail — nie trafiają do logów.
    expect(JSON.stringify(errorLog.mock.calls)).not.toContain("ania@example.com");
    errorLog.mockRestore();
  });

  it("zwycięzca wyścigu oczekuje na zatwierdzenie: komunikat o oczekiwaniu, bez linku", async () => {
    db.attendees = [];
    race.winner = { id: "a-race", event_id: "ev1", email: "ania@example.com", status: "pending" };
    expect(await register("ev1", "expo", "ania@example.com")).toEqual({
      status: "already_registered",
      message: DUPLICATE_PENDING_REGISTRATION_MESSAGE,
    });
    expect(requestAccessLinkForEmail).not.toHaveBeenCalled();
    expect(mail.confirmation).not.toHaveBeenCalled();
  });
});

describe("rejestracja — serwer sam sprawdza, czy zapisy są otwarte", () => {
  it.each([
    ["szkic", { status: "draft" }, "Wydarzenie nie zostało jeszcze opublikowane."],
    ["zamknięta rejestracja", { registration_open: false }, "Rejestracja na to wydarzenie jest obecnie zamknięta."],
    ["usunięte wydarzenie", { deleted_at: "2026-11-01T00:00:00Z" }, "Nie udało się zarejestrować. Spróbuj ponownie."],
  ])("%s: bez rekordu i bez maila", async (_label, patch, message) => {
    Object.assign(db.events[0], patch);
    expect(await register("ev1", "expo", "jan@example.com")).toEqual({ status: "error", message });
    expect(inserted).toHaveLength(0);
    expect(requestAccessLinkForEmail).not.toHaveBeenCalled();
  });
});

describe("rejestracja — wydarzenie z biletami", () => {
  it("włączony typ biletu zamyka darmową rejestrację (bez rekordu)", async () => {
    db.ticket_types = [{ event_id: "ev1", enabled: true }];
    const res = await register("ev1", "expo", "jan@example.com");
    expect(res).toEqual({ status: "error", message: "Na to wydarzenie obowiązują bilety. Wybierz bilet na stronie wydarzenia." });
    expect(inserted).toHaveLength(0);
  });

  it("wyłączone typy biletów i bilety innego wydarzenia nie blokują", async () => {
    db.ticket_types = [{ event_id: "ev1", enabled: false }, { event_id: "ev2", enabled: true }];
    expect((await register("ev1", "expo", "jan@example.com")).status).toBe("redirect");
  });
});

describe("rejestracja — limit prób (e-mail i IP)", () => {
  const RATE_LIMITED = { status: "error", message: REGISTRATION_RATE_LIMITED_MESSAGE, retryable: true };

  it("po przekroczeniu: komunikat, bez rekordu, maila, cookie, linku i sprawdzenia duplikatu", async () => {
    rateLimitCheck.mockImplementation(async () => false);
    const res = await register("ev1", "expo", "jan@example.com");
    expect(res).toEqual(RATE_LIMITED);
    expect(inserted).toHaveLength(0);
    expect(mail.confirmation).not.toHaveBeenCalled();
    expect(mail.pending).not.toHaveBeenCalled();
    expect(cookieSets).toHaveLength(0);
    expect(requestAccessLinkForEmail).not.toHaveBeenCalled();
    expect(rateLimitCheck).toHaveBeenCalledTimes(1);
    expect(rateLimitCheck.mock.calls[0][0]).toMatchObject({ eventId: "ev1", email: "jan@example.com" });
    expect(rateLimitCheck.mock.calls[0][0].headers.get("x-forwarded-for")).toBe("1.2.3.4");
  });

  it("wydarzenie z zatwierdzaniem: bez maila o oczekiwaniu", async () => {
    db.events[0].requires_approval = true;
    rateLimitCheck.mockImplementation(async () => false);
    expect(await register("ev1", "expo", "jan@example.com")).toEqual(RATE_LIMITED);
    expect(mail.pending).not.toHaveBeenCalled();
  });

  it("ta sama odpowiedź dla adresu zatwierdzonego, oczekującego i nowego (bez wyroczni)", async () => {
    rateLimitCheck.mockImplementation(async () => false);
    db.attendees = [
      { id: "a0", event_id: "ev1", email: "ania@example.com", status: "approved" },
      { id: "a1", event_id: "ev1", email: "ola@example.com", status: "pending" },
    ];
    for (const email of ["ania@example.com", "ola@example.com", "nowy@example.com"]) {
      expect(await register("ev1", "expo", email)).toEqual(RATE_LIMITED);
    }
    expect(requestAccessLinkForEmail).not.toHaveBeenCalled();
  });

  it("formularz osadzony: komunikat w ramce, bez przekierowania", async () => {
    rateLimitCheck.mockImplementation(async () => false);
    expect(await register("ev1", "expo", "jan@example.com", { embed: "1" })).toEqual(RATE_LIMITED);
  });

  it("błędny formularz i wydarzenie zamknięte/nieistniejące nie zużywają limitu", async () => {
    await register("ev1", "expo", "zly-adres");
    await register("ev1", "expo", "jan@example.com", { first_name: "x".repeat(101) });
    await register("brak", "brak", "jan@example.com");
    db.events[0].registration_open = false;
    await register("ev1", "expo", "jan@example.com");
    expect(rateLimitCheck).not.toHaveBeenCalled();
  });

  it("poniżej limitu duplikat działa jak dotąd (limiter wołany raz, przed sprawdzeniem duplikatu)", async () => {
    const res = await register("ev1", "expo", "ania@example.com");
    expect(res).toEqual({ status: "already_registered", message: DUPLICATE_REGISTRATION_MESSAGE });
    expect(rateLimitCheck).toHaveBeenCalledTimes(1);
    expect(requestAccessLinkForEmail).toHaveBeenCalledTimes(1);
  });
});

describe("rejestracja — podwójne kliknięcie / druga karta (rekord sprzed chwili)", () => {
  const secondsAgo = (s: number) => new Date(Date.now() - s * 1000).toISOString();

  const queued = (attendeeId: string, status = "pending", kind = "attendee_confirmation") =>
    db.email_outbox.push({ id: `o-${db.email_outbox.length}`, attendee_id: attendeeId, kind, status });

  it("zatwierdzony rekord sprzed kilku sekund z potwierdzeniem w kolejce: bez drugiego maila z linkiem, komunikat jak po wysłaniu linku", async () => {
    db.attendees = [{ id: "a0", event_id: "ev1", email: "ania@example.com", status: "approved", created_at: secondsAgo(5) }];
    queued("a0");
    const res = await register("ev1", "expo", "ania@example.com");
    expect(res).toEqual({ status: "already_registered", message: DUPLICATE_REGISTRATION_MESSAGE });
    expect(requestAccessLinkForEmail).not.toHaveBeenCalled();
    expect(inserted).toHaveLength(0);
    expect(cookieSets).toHaveLength(0);
    expect(mail.confirmation).not.toHaveBeenCalled();
  });

  it("bez wyroczni: obca osoba wpisująca świeżo zarejestrowany adres widzi to samo co przy starszym rekordzie", async () => {
    db.attendees = [{ id: "a0", event_id: "ev1", email: "ania@example.com", status: "approved", created_at: secondsAgo(5) }];
    queued("a0", "sent");
    const fresh = await register("ev1", "expo", "ania@example.com");
    db.attendees = [{ id: "a0", event_id: "ev1", email: "ania@example.com", status: "approved", created_at: secondsAgo(3600) }];
    const old = await register("ev1", "expo", "ania@example.com");
    expect(JSON.stringify(fresh)).toBe(JSON.stringify(old));
    // Ani przekierowania, ani cookie — przeglądarka obcej osoby nie dostaje dostępu.
    expect(cookieSets).toHaveLength(0);
  });

  it("świeży rekord z importu (bez potwierdzenia w kolejce): link wysłany, ten sam komunikat", async () => {
    db.attendees = [{ id: "a0", event_id: "ev1", email: "ania@example.com", status: "approved", created_at: secondsAgo(5) }];
    const res = await register("ev1", "expo", "ania@example.com");
    expect(res).toEqual({ status: "already_registered", message: DUPLICATE_REGISTRATION_MESSAGE });
    expect(requestAccessLinkForEmail).toHaveBeenCalledTimes(1);
    expect(inserted).toHaveLength(0);
    expect(cookieSets).toHaveLength(0);
  });

  it.each([
    ["anulowany", "a0", "cancelled", "attendee_confirmation"],
    ["nieudany", "a0", "failed", "attendee_confirmation"],
    ["innego rodzaju", "a0", "sent", "attendee_pending"],
    ["innego uczestnika", "a-inny", "sent", "attendee_confirmation"],
  ])("mail w kolejce %s nie wstrzymuje linku", async (_label, attendeeId, status, kind) => {
    db.attendees = [{ id: "a0", event_id: "ev1", email: "ania@example.com", status: "approved", created_at: secondsAgo(5) }];
    queued(attendeeId, status, kind);
    expect(await register("ev1", "expo", "ania@example.com")).toEqual({
      status: "already_registered",
      message: DUPLICATE_REGISTRATION_MESSAGE,
    });
    expect(requestAccessLinkForEmail).toHaveBeenCalledTimes(1);
  });

  it("potwierdzenie dla starszego z dwóch zatwierdzonych rekordów nie wstrzymuje linku dla najnowszego", async () => {
    db.attendees = [
      { id: "a-stary", event_id: "ev1", email: "ania@example.com", status: "approved", created_at: secondsAgo(30) },
      { id: "a-nowy", event_id: "ev1", email: "ania@example.com", status: "approved", created_at: secondsAgo(2) },
    ];
    queued("a-stary", "sent");
    await register("ev1", "expo", "ania@example.com");
    expect(requestAccessLinkForEmail).toHaveBeenCalledTimes(1);
  });

  it.each([
    ["brak tabeli (42P01)", { code: "42P01", message: "relation does not exist" }],
    ["brak tabeli (PGRST205)", { code: "PGRST205", message: "not in schema cache" }],
    ["błąd zapytania", DB_TIMEOUT],
  ])("%s przy odczycie kolejki: link wysłany jak dotąd, bez adresu w logach", async (_label, err) => {
    db.attendees = [{ id: "a0", event_id: "ev1", email: "ania@example.com", status: "approved", created_at: secondsAgo(5) }];
    queued("a0");
    outbox.error = err;
    const errorLog = vi.spyOn(console, "error").mockImplementation(() => {});
    expect(await register("ev1", "expo", "ania@example.com")).toEqual({
      status: "already_registered",
      message: DUPLICATE_REGISTRATION_MESSAGE,
    });
    expect(requestAccessLinkForEmail).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(errorLog.mock.calls)).not.toContain("ania@example.com");
    errorLog.mockRestore();
  });

  it("rekord starszy niż minuta: link wysyłany jak dotąd", async () => {
    db.attendees = [{ id: "a0", event_id: "ev1", email: "ania@example.com", status: "approved", created_at: secondsAgo(61) }];
    expect(await register("ev1", "expo", "ania@example.com")).toEqual({
      status: "already_registered",
      message: DUPLICATE_REGISTRATION_MESSAGE,
    });
    expect(requestAccessLinkForEmail).toHaveBeenCalledTimes(1);
  });

  it("świeży, ale tylko oczekujący rekord: komunikat o oczekiwaniu (bez zmian)", async () => {
    db.attendees = [{ id: "a0", event_id: "ev1", email: "ania@example.com", status: "pending", created_at: secondsAgo(5) }];
    expect(await register("ev1", "expo", "ania@example.com")).toEqual({
      status: "already_registered",
      message: DUPLICATE_PENDING_REGISTRATION_MESSAGE,
    });
    expect(requestAccessLinkForEmail).not.toHaveBeenCalled();
  });

  it("wyścig (23505), zwycięzca sprzed chwili: bez drugiego maila z linkiem", async () => {
    db.attendees = [];
    race.winner = { id: "a-race", event_id: "ev1", email: "ania@example.com", status: "approved", created_at: secondsAgo(0) };
    queued("a-race");
    const errorLog = vi.spyOn(console, "error").mockImplementation(() => {});
    expect(await register("ev1", "expo", "ania@example.com")).toEqual({
      status: "already_registered",
      message: DUPLICATE_REGISTRATION_MESSAGE,
    });
    expect(requestAccessLinkForEmail).not.toHaveBeenCalled();
    expect(cookieSets).toHaveLength(0);
    errorLog.mockRestore();
  });

  it("isRecentRegistration: granice i brak daty", () => {
    const now = Date.parse("2026-12-17T12:00:00Z");
    const at = (ms: number) => ({ status: "approved" as const, approvedCreatedAt: new Date(now - ms).toISOString() });
    expect(isRecentRegistration(at(0), now)).toBe(true);
    expect(isRecentRegistration(at(RECENT_REGISTRATION_MS - 1), now)).toBe(true);
    expect(isRecentRegistration(at(RECENT_REGISTRATION_MS), now)).toBe(false);
    expect(isRecentRegistration(at(-5_000), now)).toBe(true); // zegar bazy minimalnie z przodu
    expect(isRecentRegistration({ status: "approved", approvedCreatedAt: null }, now)).toBe(false);
    expect(isRecentRegistration({ status: "approved", approvedCreatedAt: "nie-data" }, now)).toBe(false);
    expect(isRecentRegistration({ status: "pending", approvedCreatedAt: null }, now)).toBe(false);
    expect(isRecentRegistration(null, now)).toBe(false);
  });
});

describe("rejestracja — równoległe odczyty nie zmieniają kolejności decyzji", () => {
  it("błąd sprawdzenia biletów przy szkicu: nadal komunikat o szkicu (bilety odbierane po walidacji wydarzenia)", async () => {
    db.events[0].status = "draft";
    failing.table = "ticket_types";
    const res = await register("ev1", "expo", "jan@example.com");
    expect(res).toEqual({ status: "error", message: "Wydarzenie nie zostało jeszcze opublikowane." });
    expect(rateLimitCheck).not.toHaveBeenCalled();
  });

  it("limit prób przy zarejestrowanym adresie: odczyt duplikatu bez skutków (bez linku)", async () => {
    rateLimitCheck.mockImplementation(async () => false);
    db.attendees = [{ id: "a0", event_id: "ev1", email: "ania@example.com", status: "approved", created_at: new Date().toISOString() }];
    expect(await register("ev1", "expo", "ania@example.com")).toMatchObject({ message: REGISTRATION_RATE_LIMITED_MESSAGE });
    expect(requestAccessLinkForEmail).not.toHaveBeenCalled();
  });

  it("błąd odczytu duplikatu przy wyczerpanym limicie: odpowiedź o limicie, bez nieobsłużonego błędu", async () => {
    rateLimitCheck.mockImplementation(async () => false);
    failing.table = "attendees";
    const errorLog = vi.spyOn(console, "error").mockImplementation(() => {});
    expect(await register("ev1", "expo", "ania@example.com")).toMatchObject({ message: REGISTRATION_RATE_LIMITED_MESSAGE });
    expect(JSON.stringify(errorLog.mock.calls)).not.toContain("ania@example.com");
    errorLog.mockRestore();
  });
});
