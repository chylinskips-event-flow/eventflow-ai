import { describe, it, expect, vi, beforeEach } from "vitest";
import {
  requestAccessLinkCore,
  hashForRateLimit,
  clientIpFromHeaders,
  ACCESS_LINK_MAX_PER_EMAIL,
  ACCESS_LINK_MAX_PER_IP,
  ACCESS_LINK_SENT_MESSAGE,
  ACCESS_LINK_ERROR_MESSAGE,
  ACCESS_LINK_RATE_LIMITED_MESSAGE,
  ACCESS_LINK_WINDOW_MINUTES,
  type AccessLinkDeps,
  type AccessLinkEvent,
} from "../access-link-core";

const EVENT: AccessLinkEvent = { id: "ev1", name: "Expo", slug: "expo", status: "published" };
const REGISTERED = "ania@example.com";
const SHARED = "biuro@example.com"; // dwa zatwierdzone rekordy na jeden adres
const ANIA = { first_name: "Ania", last_name: "Nowak", email: "Ania@Example.com", qr_code_token: "tok-1", created_at: "2026-10-01T09:00:00Z" };
const JAN = { first_name: "Jan", last_name: "Kowalski", email: "biuro@example.com", qr_code_token: "tok-2", created_at: "2026-10-02T09:00:00Z" };
const OLA = { first_name: "Ola", last_name: "Wiśniewska", email: "Biuro@example.com", qr_code_token: "tok-3", created_at: "2026-10-03T09:00:00Z" };

type Row = { eventId: string; emailHash: string; ipHash: string; at: number };

function makeDeps(over: Partial<AccessLinkDeps> = {}) {
  const rows: Row[] = [];
  const tasks: (() => Promise<void>)[] = [];
  let clock = Date.parse("2026-10-20T10:00:00Z");
  const sendLinks = vi.fn(async () => {});
  const deps: AccessLinkDeps = {
    findEvent: async (slug) => (slug === EVENT.slug ? EVENT : null),
    isSuspended: async () => false,
    // Atrapa atomowej funkcji w bazie: sprawdzenie i zapis bez przerwy (jak w transakcji).
    tryRecord: async ({ eventId, emailHash, ipHash, since, maxPerEmail, maxPerIp }) => {
      const email = rows.filter((r) => r.emailHash === emailHash && r.at >= since.getTime()).length;
      const ip = rows.filter((r) => r.ipHash === ipHash && r.at >= since.getTime()).length;
      if (email >= maxPerEmail || ip >= maxPerIp) return false;
      rows.push({ eventId, emailHash, ipHash, at: clock });
      return true;
    },
    findApprovedAttendees: async (eventId, email) =>
      eventId !== EVENT.id ? [] : email === REGISTERED ? [ANIA] : email === SHARED ? [JAN, OLA] : [],
    sendLinks,
    schedule: (task) => void tasks.push(task),
    now: () => new Date(clock),
    ...over,
  };
  const flush = async () => {
    while (tasks.length) await tasks.shift()!();
  };
  return { deps, rows, tasks, sendLinks, flush, advance: (ms: number) => (clock += ms) };
}

const req = (email: unknown, ip = "1.2.3.4", slug = "expo") => ({ slug, email, ip });

describe("requestAccessLinkCore — „Wejdź ponownie”", () => {
  let t: ReturnType<typeof makeDeps>;
  beforeEach(() => {
    t = makeDeps();
  });

  it("zarejestrowany adres: wysyła link po odpowiedzi (wielkość liter i spacje bez znaczenia)", async () => {
    const res = await requestAccessLinkCore(t.deps, req("  ANIA@example.com "));
    expect(res).toEqual({ status: "sent", message: ACCESS_LINK_SENT_MESSAGE });
    expect(t.sendLinks).not.toHaveBeenCalled(); // wysyłka dopiero po odpowiedzi (after)
    await t.flush();
    expect(t.sendLinks).toHaveBeenCalledTimes(1);
    expect(t.sendLinks).toHaveBeenCalledWith({ attendees: [ANIA], event: EVENT });
  });

  it("dwa zatwierdzone rekordy na jeden adres: JEDEN mail z obydwoma, odpowiedź bez zmian", async () => {
    const single = await requestAccessLinkCore(t.deps, req(REGISTERED, "1.1.1.1"));
    const shared = await requestAccessLinkCore(t.deps, req(SHARED, "2.2.2.2"));
    expect(JSON.stringify(shared)).toBe(JSON.stringify(single));
    t.sendLinks.mockClear();
    t.tasks.shift(); // zadanie pierwszej prośby (jeden rekord) pomijamy
    await t.flush();
    expect(t.sendLinks).toHaveBeenCalledTimes(1);
    expect(t.sendLinks).toHaveBeenCalledWith({ attendees: [JAN, OLA], event: EVENT });
  });

  it("nieznany adres: nic nie wysyła", async () => {
    await requestAccessLinkCore(t.deps, req("obcy@example.com"));
    await t.flush();
    expect(t.sendLinks).not.toHaveBeenCalled();
  });

  it("odpowiedź identyczna dla adresu znanego i nieznanego (treść, status, ta sama ścieżka zapisu)", async () => {
    const known = await requestAccessLinkCore(t.deps, req(REGISTERED, "1.1.1.1"));
    const unknown = await requestAccessLinkCore(t.deps, req("obcy@example.com", "2.2.2.2"));
    expect(JSON.stringify(unknown)).toBe(JSON.stringify(known));
    // Obie prośby zliczone do limitu i obie zaplanowały wyszukanie dopiero po odpowiedzi.
    expect(t.rows).toHaveLength(2);
    expect(t.tasks).toHaveLength(2);
  });

  it("limit na adres: po 3 prośbach w 15 min kolejna odrzucona — także dla nieznanego adresu", async () => {
    for (const email of [REGISTERED, "obcy@example.com"]) {
      const local = makeDeps();
      for (let i = 0; i < ACCESS_LINK_MAX_PER_EMAIL; i++) {
        expect((await requestAccessLinkCore(local.deps, req(email, `10.0.0.${i}`))).status).toBe("sent");
      }
      const blocked = await requestAccessLinkCore(local.deps, req(email, "10.0.0.99"));
      expect(blocked.status).toBe("rate_limited");
      expect(local.tasks).toHaveLength(ACCESS_LINK_MAX_PER_EMAIL);
    }
  });

  it("limit mija po 15 minutach", async () => {
    for (let i = 0; i < ACCESS_LINK_MAX_PER_EMAIL; i++) await requestAccessLinkCore(t.deps, req(REGISTERED));
    expect((await requestAccessLinkCore(t.deps, req(REGISTERED))).status).toBe("rate_limited");
    t.advance(15 * 60_000 + 1);
    expect((await requestAccessLinkCore(t.deps, req(REGISTERED))).status).toBe("sent");
  });

  it("limit na IP: różne adresy z jednego IP", async () => {
    for (let i = 0; i < ACCESS_LINK_MAX_PER_IP; i++) {
      expect((await requestAccessLinkCore(t.deps, req(`osoba${i}@example.com`))).status).toBe("sent");
    }
    expect((await requestAccessLinkCore(t.deps, req("kolejna@example.com"))).status).toBe("rate_limited");
  });

  it("sala za jednym NAT-em: limit IP wystarcza na 150 różnych adresów, 151. odrzucony", async () => {
    // Konferencja: setki telefonów w jednym Wi-Fi wychodzą z jednego adresu IP.
    expect(ACCESS_LINK_MAX_PER_IP).toBe(150);
    expect(ACCESS_LINK_MAX_PER_EMAIL).toBe(3);
    expect(ACCESS_LINK_WINDOW_MINUTES).toBe(15);
    const results = [];
    for (let i = 0; i < ACCESS_LINK_MAX_PER_IP; i++) {
      results.push(await requestAccessLinkCore(t.deps, req(`uczestnik${i}@example.com`, "203.0.113.7")));
    }
    expect(results.every((r) => r.status === "sent")).toBe(true);
    const limited = await requestAccessLinkCore(t.deps, req("uczestnik-nadmiarowy@example.com", "203.0.113.7"));
    expect(limited).toEqual({ status: "rate_limited", message: ACCESS_LINK_RATE_LIMITED_MESSAGE });
    // Anty-enumeracja: odrzucona prośba nigdy nie udaje wysłanej i nic nie planuje.
    expect(limited.message).not.toMatch(/wysłaliśmy/i);
    expect(t.tasks).toHaveLength(ACCESS_LINK_MAX_PER_IP);
    // Inny adres IP (inna sieć) działa dalej.
    expect((await requestAccessLinkCore(t.deps, req("ktos@example.com", "198.51.100.1"))).status).toBe("sent");
  });

  it("nie przechowuje surowego e-maila ani IP — tylko hashe", async () => {
    await requestAccessLinkCore(t.deps, req(REGISTERED, "9.9.9.9"));
    expect(t.rows[0].emailHash).toBe(hashForRateLimit("email", REGISTERED));
    expect(JSON.stringify(t.rows)).not.toContain("example.com");
    expect(JSON.stringify(t.rows)).not.toContain("9.9.9.9");
  });

  it("niepoprawny e-mail: komunikat walidacji, bez zapisu i wysyłki", async () => {
    for (const bad of ["", "ania", "a@b", null, 42]) {
      expect((await requestAccessLinkCore(t.deps, req(bad))).status).toBe("invalid");
    }
    expect(t.rows).toHaveLength(0);
  });

  it("szkic, zawieszone lub nieistniejące wydarzenie: neutralny komunikat, nic się nie dzieje", async () => {
    const draft = makeDeps({ findEvent: async () => ({ ...EVENT, status: "draft" }) });
    const suspended = makeDeps({ isSuspended: async () => true });
    const cases: [ReturnType<typeof makeDeps>, string][] = [[draft, "expo"], [suspended, "expo"], [t, "brak"]];
    for (const [d, slug] of cases) {
      const res = await requestAccessLinkCore(d.deps, req(REGISTERED, "1.2.3.4", slug));
      expect(res.status).toBe("unavailable");
      expect(d.rows).toHaveLength(0);
      expect(d.tasks).toHaveLength(0);
    }
  });

  it("błąd bazy przy odczycie wydarzenia: „spróbuj za chwilę” (error), nie „niedostępne”", async () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    const dbError = Object.assign(new Error("[db] event by slug read failed: 57014"), {
      name: "TransientDbError",
      code: "57014",
    });
    const broken = makeDeps({
      findEvent: async () => {
        throw dbError;
      },
    });
    const res = await requestAccessLinkCore(broken.deps, req(REGISTERED));
    expect(res).toEqual({ status: "error", message: ACCESS_LINK_ERROR_MESSAGE });
    expect(broken.rows).toHaveLength(0);
    expect(broken.tasks).toHaveLength(0);
    // W logach tylko kod błędu — bez adresu e-mail.
    expect(JSON.stringify(spy.mock.calls)).not.toContain("example.com");
    expect(JSON.stringify(spy.mock.calls)).toContain("57014");
    spy.mockRestore();
  });

  it("błąd sprawdzenia zawieszenia: także status error, bez zapisu", async () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    const broken = makeDeps({
      isSuspended: async () => {
        throw new Error("fetch failed");
      },
    });
    expect((await requestAccessLinkCore(broken.deps, req(REGISTERED))).status).toBe("error");
    expect(broken.rows).toHaveLength(0);
    spy.mockRestore();
  });

  it("po evencie (completed) uczestnik nadal może poprosić o link", async () => {
    const done = makeDeps({ findEvent: async () => ({ ...EVENT, status: "completed" }) });
    expect((await requestAccessLinkCore(done.deps, req(REGISTERED))).status).toBe("sent");
  });

  it("awaria tabeli limitu (np. brak migracji): błąd, bez wysyłki", async () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    const broken = makeDeps({
      tryRecord: async () => {
        throw new Error("function does not exist");
      },
    });
    const res = await requestAccessLinkCore(broken.deps, req(REGISTERED));
    expect(res.status).toBe("error");
    expect(broken.tasks).toHaveLength(0);
    spy.mockRestore();
  });

  it("równoległe prośby dla jednego adresu: wysyłka najwyżej do limitu", async () => {
    const results = await Promise.all(
      Array.from({ length: 30 }, (_, i) => requestAccessLinkCore(t.deps, req(REGISTERED, `10.1.0.${i}`))),
    );
    expect(results.filter((r) => r.status === "sent")).toHaveLength(ACCESS_LINK_MAX_PER_EMAIL);
    expect(results.filter((r) => r.status === "rate_limited")).toHaveLength(30 - ACCESS_LINK_MAX_PER_EMAIL);
    await t.flush();
    expect(t.sendLinks).toHaveBeenCalledTimes(ACCESS_LINK_MAX_PER_EMAIL);
  });

  it("limit sprawdzany i zapisywany jednym wywołaniem z limitami z konfiguracji", async () => {
    const tryRecord = vi.fn(async () => true);
    const d = makeDeps({ tryRecord });
    await requestAccessLinkCore(d.deps, req(REGISTERED, "3.3.3.3"));
    expect(tryRecord).toHaveBeenCalledTimes(1);
    expect(tryRecord).toHaveBeenCalledWith(
      expect.objectContaining({
        eventId: EVENT.id,
        emailHash: hashForRateLimit("email", REGISTERED),
        ipHash: hashForRateLimit("ip", "3.3.3.3"),
        maxPerEmail: ACCESS_LINK_MAX_PER_EMAIL,
        maxPerIp: ACCESS_LINK_MAX_PER_IP,
      }),
    );
  });

  it("nieznany adres IP: każde żądanie ma własny kubełek IP, działa tylko limit na e-mail", async () => {
    const tryRecord = vi.fn(async (_p: Parameters<AccessLinkDeps["tryRecord"]>[0]) => true);
    const d = makeDeps({ tryRecord });
    await requestAccessLinkCore(d.deps, req("a@example.com", "unknown"));
    await requestAccessLinkCore(d.deps, req("b@example.com", "unknown"));
    const [first, second] = tryRecord.mock.calls.map((c) => c[0].ipHash);
    expect(first).not.toBe(second);
    expect(first).not.toBe(hashForRateLimit("ip", "unknown"));
  });

  it("nieznany adres IP: wiele osób bez nagłówków nie wyczerpuje wspólnego limitu IP", async () => {
    for (let i = 0; i < ACCESS_LINK_MAX_PER_IP + 5; i++) {
      const res = await requestAccessLinkCore(t.deps, req(`osoba${i}@example.com`, "unknown"));
      expect(res.status).toBe("sent");
    }
    // Limit na e-mail nadal działa.
    for (let i = 0; i < ACCESS_LINK_MAX_PER_EMAIL - 1; i++) {
      await requestAccessLinkCore(t.deps, req("osoba0@example.com", "unknown"));
    }
    expect((await requestAccessLinkCore(t.deps, req("osoba0@example.com", "unknown"))).status).toBe("rate_limited");
  });

  it("błąd wysyłki maila nie zmienia odpowiedzi (dzieje się po niej)", async () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    const failing = makeDeps({
      sendLinks: async () => {
        throw new Error("Resend down");
      },
    });
    const res = await requestAccessLinkCore(failing.deps, req(REGISTERED));
    expect(res.status).toBe("sent");
    await failing.flush();
    expect(spy).toHaveBeenCalled();
    spy.mockRestore();
  });
});

describe("clientIpFromHeaders", () => {
  it("pierwszy adres z x-forwarded-for, potem x-real-ip", () => {
    expect(clientIpFromHeaders(new Headers({ "x-forwarded-for": "5.5.5.5, 10.0.0.1" }))).toBe("5.5.5.5");
    expect(clientIpFromHeaders(new Headers({ "x-real-ip": "6.6.6.6" }))).toBe("6.6.6.6");
    expect(clientIpFromHeaders(new Headers())).toBe("unknown");
  });

  it("kolejność: x-vercel-forwarded-for → x-real-ip → x-forwarded-for", () => {
    const all = { "x-vercel-forwarded-for": "7.7.7.7", "x-real-ip": "6.6.6.6", "x-forwarded-for": "9.9.9.9, 10.0.0.1" };
    expect(clientIpFromHeaders(new Headers(all))).toBe("7.7.7.7");
    expect(clientIpFromHeaders(new Headers({ "x-real-ip": "6.6.6.6", "x-forwarded-for": "9.9.9.9" }))).toBe("6.6.6.6");
    expect(clientIpFromHeaders(new Headers({ "x-vercel-forwarded-for": " 8.8.8.8 , 10.0.0.2" }))).toBe("8.8.8.8");
  });

  it("puste nagłówki pomijane", () => {
    expect(clientIpFromHeaders(new Headers({ "x-vercel-forwarded-for": " ", "x-real-ip": "", "x-forwarded-for": "5.5.5.5" }))).toBe("5.5.5.5");
    expect(clientIpFromHeaders(new Headers({ "x-forwarded-for": " , " }))).toBe("unknown");
  });
});
