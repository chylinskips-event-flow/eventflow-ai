import { beforeEach, describe, expect, it, vi } from "vitest";
import { decodeGuestFile, GUEST_IMPORT_MAX, parseGuestList } from "@/lib/guest-import-core";

// Import listy gości i wysyłka biletów. Bez bazy i bez maili: atrapy klienta i wysyłki.

type Row = Record<string, unknown>;
type Filter = (r: Row) => boolean;

const db = {
  attendees: [] as Row[],
  partners: [] as Row[],
  // Stara baza: brak kolumny attendees.partner_id (select z nią → 42703).
  noPartnerColumn: false,
  failInsert: false,
  // Konflikt indeksu przy każdym zapisie (adres „wciąż zajmowany”).
  alwaysConflict: false,
  inserts: 0,
  // Wywoływane tuż przed zapisem — symuluje równoległą rejestrację między odczytem a insertem.
  beforeInsert: null as null | ((attempt: number) => void),
};

const ACTIVE = ["pending", "approved"];
const norm = (e: unknown) => String(e ?? "").trim().toLowerCase();
// Błąd jak z supabase-js: details zawiera adres e-mail.
const conflictError = (email: string) => ({
  code: "23505",
  message: 'duplicate key value violates unique constraint "attendees_event_email_active_key"',
  details: `Key (event_id, lower(btrim(email)))=(ev, ${email}) already exists.`,
});
const mail = { sent: [] as string[], failFor: new Set<string>(), partnerNames: [] as (string | undefined)[] };
const plan = { limit: null as number | null };

function builder(table = "attendees") {
  const filters: Filter[] = [];
  let columns = "";
  let action: "select" | "update" | "insert" = "select";
  let payload: Row | Row[] = {};
  let head = false;
  let returning = false;
  let max = Infinity;
  const orderCols: string[] = [];
  const source = () => (table === "partners" ? db.partners : db.attendees);
  const rows = () => source().filter((r) => filters.every((f) => f(r)));
  // Jak PostgREST: porządek z .order(), najwyżej 1000 wierszy na zapytanie (max_rows).
  const sorted = () =>
    orderCols.length === 0
      ? rows()
      : [...rows()].sort((a, b) => {
          for (const c of orderCols) {
            const x = String(a[c] ?? "");
            const y = String(b[c] ?? "");
            if (x !== y) return x < y ? -1 : 1;
          }
          return 0;
        });

  const run = () => {
    if (action === "insert") {
      db.inserts++;
      db.beforeInsert?.(db.inserts);
      if (db.failInsert) return { error: { code: "XX000", message: "x" } };
      const batch = payload as Row[];
      if (db.alwaysConflict) return { error: conflictError(String(batch[0]?.email)) };
      // Unikalny indeks: jeden aktywny wiersz na adres w wydarzeniu — cała partia odrzucona.
      const clash = batch.find((n) =>
        db.attendees.some((r) => r.event_id === n.event_id && ACTIVE.includes(r.status as string) && norm(r.email) === norm(n.email)),
      );
      if (clash) return { error: conflictError(String(clash.email)) };
      db.attendees.push(...(payload as Row[]).map((r, i) => ({ id: `new-${db.attendees.length + i}`, ticket_sent_at: null, ...r })));
      return { error: null };
    }
    if (action === "update") {
      const hit = rows();
      hit.forEach((r) => Object.assign(r, payload));
      return { data: returning ? hit : null, error: null };
    }
    return head ? { count: rows().length, error: null } : { data: sorted().slice(0, Math.min(max, 1000)), error: null };
  };

  const b: Record<string, unknown> = {
    select: (c?: string, o?: { head?: boolean }) => {
      if (action === "update") returning = true;
      columns = c ?? "";
      head = !!o?.head;
      return b;
    },
    insert: (p: Row[]) => ((action = "insert"), (payload = p), b),
    update: (p: Row) => ((action = "update"), (payload = p), b),
    eq: (c: string, v: unknown) => (filters.push((r) => r[c] === v), b),
    in: (c: string, v: unknown[]) => (filters.push((r) => v.includes(r[c])), b),
    is: (c: string) => (filters.push((r) => r[c] == null), b),
    not: (c: string) => (filters.push((r) => r[c] != null), b),
    gt: (c: string, v: unknown) => (filters.push((r) => String(r[c]) > String(v)), b),
    order: (c: string) => (orderCols.push(c), b),
    limit: (n: number) => ((max = n), b),
    range: () => b,
    maybeSingle: async () =>
      db.noPartnerColumn && table === "attendees" && columns.includes("partner_id")
        ? { data: null, error: { code: "42703", message: "column attendees.partner_id does not exist" } }
        : { data: rows()[0] ?? null, error: null },
    then: (done: (v: unknown) => unknown) => Promise.resolve(run()).then(done),
  };
  return b;
}

vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => ({ from: (t: string) => builder(t) }) }));
vi.mock("@/lib/entitlements", () => ({ getLimit: async () => plan.limit }));
vi.mock("@/lib/duplicate-registration", () => ({
  ACTIVE_REGISTRATION_STATUSES: ["pending", "approved"],
  isActiveEmailConflict: (e: { code?: string; message?: string } | null) =>
    e?.code === "23505" && !!e.message?.includes("attendees_event_email_active_key"),
}));
vi.mock("@/lib/email/attendee-confirmation", () => ({
  sendAttendeeConfirmationEmail: async ({ to, partnerName }: { to: string; partnerName?: string }) => {
    if (mail.failFor.has(to)) throw new Error("Resend error");
    mail.sent.push(to);
    mail.partnerNames.push(partnerName);
  },
}));
const own = { event: null as null | Row };
vi.mock("@/lib/events", () => ({ getOwnEvent: async () => own.event }));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("next/headers", () => ({ headers: async () => new Headers({ host: "eventro.pl" }) }));

const lib = await import("@/lib/guest-import");
const actions = await import("@/app/(organizer)/admin/events/[eventId]/attendees/guest-actions");

const event = { id: "ev", organization_id: "org", slug: "s", name: "E" };
const guest = (email: string) => ({ firstName: "Jan", lastName: "Nowak", email, company: null, jobTitle: null });
const queued = (id: string, over: Row = {}) => ({
  id,
  event_id: "ev",
  email: `${id}@x.pl`,
  first_name: "Jan",
  status: "approved",
  imported_at: "2026-11-06",
  ticket_sent_at: null,
  ...over,
});

beforeEach(() => {
  db.attendees = [];
  db.partners = [];
  db.noPartnerColumn = false;
  db.failInsert = false;
  db.alwaysConflict = false;
  db.inserts = 0;
  db.beforeInsert = null;
  mail.sent = [];
  mail.failFor = new Set();
  mail.partnerNames = [];
  plan.limit = null;
  own.event = event;
  vi.useFakeTimers({ toFake: ["setTimeout"], shouldAdvanceTime: true, advanceTimeDelta: 1000 });
});

describe("odczyt listy", () => {
  it("wklejka z Excela z nagłówkiem, kolumny w dowolnej kolejności", () => {
    const { guests, errors } = parseGuestList("Firma\tE-mail\tNazwisko\tImię\nAcme\tJAN@Firma.pl\tNowak\tJan\n");
    expect(errors).toEqual([]);
    expect(guests).toEqual([
      { firstName: "Jan", lastName: "Nowak", email: "jan@firma.pl", company: "Acme", jobTitle: null },
    ]);
  });

  it("CSV ze średnikiem, BOM i polami w cudzysłowach", () => {
    const { guests } = parseGuestList('﻿Imię;Nazwisko;Email;Firma\r\nŻaneta;Łuk;z@x.pl;"Firma; ""Żółć"" sp. z o.o."\r\n');
    expect(guests[0]).toMatchObject({ firstName: "Żaneta", company: 'Firma; "Żółć" sp. z o.o.' });
  });

  it("bez nagłówka: układ wyznacza kolumna z adresem", () => {
    expect(parseGuestList("Jan,Nowak,jan@x.pl,Acme,CEO").guests[0]).toMatchObject({
      firstName: "Jan", lastName: "Nowak", company: "Acme", jobTitle: "CEO",
    });
    expect(parseGuestList("Jan Maria Nowak;jan@x.pl").guests[0]).toMatchObject({
      firstName: "Jan", lastName: "Maria Nowak",
    });
  });

  it("zły wiersz trafia do błędów z numerem, reszta przechodzi", () => {
    const { guests, errors } = parseGuestList(
      "Imię;Nazwisko;Email\nJan;Nowak;jan@x.pl\nAdam;Kot;zly-adres\n;;\nEwa;;ewa@x.pl\nJan;Inny;JAN@x.pl",
    );
    expect(guests).toHaveLength(1);
    expect(errors.map((e) => [e.line, e.reason])).toEqual([
      [3, "Brak poprawnego adresu e-mail"],
      [5, "Brak imienia lub nazwiska"],
      [6, "Ten adres jest już wyżej na liście"],
    ]);
  });

  it("limit wierszy w jednym imporcie", () => {
    const text = Array.from({ length: GUEST_IMPORT_MAX + 1 }, (_, i) => `A;B;a${i}@x.pl`).join("\n");
    const { guests, errors } = parseGuestList(text);
    expect(guests).toHaveLength(GUEST_IMPORT_MAX);
    expect(errors).toHaveLength(1);
  });

  it("plik z polskiego Excela w Windows-1250", () => {
    const bytes = new Uint8Array([0xb3, 0xf3, 0xbf]).buffer; // łóż
    expect(decodeGuestFile(bytes)).toBe("łóż");
    expect(decodeGuestFile(new TextEncoder().encode("łóż").buffer as ArrayBuffer)).toBe("łóż");
  });
});

describe("import", () => {
  it("gość jest zatwierdzony, bez zgód i poza networkingiem; maile nie wychodzą", async () => {
    expect(await lib.importGuests(event, [guest("a@x.pl")])).toEqual({ ok: true, added: 1, skipped: 0 });
    const row = db.attendees[0];
    expect(row).toMatchObject({ status: "approved", networking_visible: false, email: "a@x.pl" });
    expect(row.imported_at).toBeTruthy();
    expect(row.gdpr_consent_at).toBeUndefined();
    expect(mail.sent).toEqual([]);
  });

  it("już zapisany adres jest pomijany bez względu na wielkość liter, odrzucony nie blokuje", async () => {
    db.attendees = [
      { event_id: "ev", email: "A@x.pl", status: "approved" },
      { event_id: "ev", email: "b@x.pl", status: "rejected" },
      { event_id: "inne", email: "c@x.pl", status: "approved" },
    ];
    const result = await lib.importGuests(event, [guest("a@x.pl"), guest("b@x.pl"), guest("c@x.pl")]);
    expect(result).toEqual({ ok: true, added: 2, skipped: 1 });
  });

  it("ponowny import tej samej listy nic nie dubluje", async () => {
    db.attendees = [];
    await lib.importGuests(event, [guest("a@x.pl")]);
    db.attendees[0].event_id = "ev";
    expect(await lib.importGuests(event, [guest("a@x.pl")])).toEqual({ ok: true, added: 0, skipped: 1 });
    expect(db.attendees).toHaveLength(1);
  });

  it("przekroczenie limitu planu: nikt nie zostaje dodany", async () => {
    plan.limit = 1;
    expect(await lib.importGuests(event, [guest("a@x.pl"), guest("b@x.pl")])).toMatchObject({ ok: false });
    expect(db.attendees).toHaveLength(0);
  });

  it("przekroczenie limitu ma powód limit (bez dopasowywania komunikatu)", async () => {
    plan.limit = 1;
    expect(await lib.importGuests(event, [guest("a@x.pl"), guest("b@x.pl")])).toMatchObject({ ok: false, reason: "limit" });
  });

  it("równoległa rejestracja w trakcie importu: zajęty adres pominięty, reszta zapisana", async () => {
    db.beforeInsert = (attempt) => {
      if (attempt === 1) db.attendees.push({ id: "rej", event_id: "ev", email: "B@x.pl ", status: "pending" });
    };
    const result = await lib.importGuests(event, [guest("a@x.pl"), guest("b@x.pl"), guest("c@x.pl")]);
    expect(result).toEqual({ ok: true, added: 2, skipped: 1 });
    expect(db.inserts).toBe(2);
    expect(db.attendees.filter((r) => norm(r.email) === "b@x.pl")).toHaveLength(1);
    expect(db.attendees.map((r) => r.email).sort()).toEqual(["B@x.pl ", "a@x.pl", "c@x.pl"]);
  });

  it("wszystkie adresy zajęte w międzyczasie: nic nie dodane, wszystkie pominięte", async () => {
    db.beforeInsert = (attempt) => {
      if (attempt === 1) db.attendees.push({ id: "rej", event_id: "ev", email: "a@x.pl", status: "approved" });
    };
    expect(await lib.importGuests(event, [guest("a@x.pl")])).toEqual({ ok: true, added: 0, skipped: 1 });
    expect(db.inserts).toBe(1);
    expect(db.attendees).toHaveLength(1);
  });

  it("kolejne równoległe rejestracje: ponawia z coraz mniejszą partią", async () => {
    db.beforeInsert = (attempt) => {
      if (attempt <= 2) db.attendees.push({ id: `r${attempt}`, event_id: "ev", email: `g${attempt}@x.pl`, status: "approved" });
    };
    const result = await lib.importGuests(event, [guest("g1@x.pl"), guest("g2@x.pl"), guest("g3@x.pl")]);
    expect(result).toEqual({ ok: true, added: 1, skipped: 2 });
    expect(db.inserts).toBe(3);
  });

  it("konflikt nie ustępuje: po 3 próbach błąd z powodem conflict, bez adresu w logach", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    db.alwaysConflict = true;
    const result = await lib.importGuests(event, [guest("a@x.pl")]);
    expect(result).toEqual({ ok: false, error: "Nie udało się dodać gości. Nikt nie został zapisany.", reason: "conflict" });
    expect(db.inserts).toBe(3);
    expect(JSON.stringify(log.mock.calls)).not.toContain("a@x.pl");
    log.mockRestore();
  });

  it("inny błąd zapisu nie jest ponawiany", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    db.failInsert = true;
    expect(await lib.importGuests(event, [guest("a@x.pl")])).toMatchObject({ ok: false, reason: "insert" });
    expect(db.inserts).toBe(1);
    log.mockRestore();
  });

  it("nie właściciel wydarzenia nie importuje i nie wysyła", async () => {
    own.event = null;
    expect(await actions.importGuestList("ev", "Jan;Nowak;a@x.pl")).toMatchObject({ ok: false });
    expect(await actions.sendOneTicket("ev", "a")).toMatchObject({ ok: false });
    await expect(actions.sendTickets("ev", [])).rejects.toThrow();
    expect(db.attendees).toHaveLength(0);
    expect(mail.sent).toEqual([]);
  });
});

describe("wysyłka biletów", () => {
  const ev = event as never;

  it("kolejka to tylko zaimportowani bez biletu i zatwierdzeni", async () => {
    db.attendees = [
      queued("a"),
      queued("sam-sie-zapisal", { imported_at: null }),
      queued("wyslany", { ticket_sent_at: "2026-11-06" }),
      queued("odrzucony", { status: "rejected" }),
      queued("obcy", { event_id: "inne" }),
    ];
    expect(await lib.countTicketQueue("ev")).toBe(1);
    expect(await lib.sendTicketBatch(ev, "https://x", [])).toEqual({ sent: 1, failed: [], remaining: 0 });
    expect(mail.sent).toEqual(["a@x.pl"]);
  });

  it("partia ma limit, kolejne wywołanie wysyła resztę bez powtórek", async () => {
    db.attendees = Array.from({ length: lib.TICKET_BATCH_SIZE + 2 }, (_, i) => queued(`g${i}`));
    const first = await lib.sendTicketBatch(ev, "https://x", []);
    expect(first).toMatchObject({ sent: lib.TICKET_BATCH_SIZE, remaining: 2 });
    await lib.sendTicketBatch(ev, "https://x", []);
    expect(new Set(mail.sent).size).toBe(mail.sent.length);
    expect(mail.sent).toHaveLength(lib.TICKET_BATCH_SIZE + 2);
  }, 30000);

  it("błąd wysyłki zwraca osobę do kolejki, a pominięcie chroni przed zapętleniem", async () => {
    db.attendees = [queued("a"), queued("b")];
    mail.failFor.add("a@x.pl");
    const first = await lib.sendTicketBatch(ev, "https://x", []);
    expect(first).toEqual({ sent: 1, failed: ["a"], remaining: 1 });
    expect(db.attendees[0].ticket_sent_at).toBeNull();
    expect(await lib.sendTicketBatch(ev, "https://x", ["a"])).toEqual({ sent: 0, failed: [], remaining: 1 });
  });

  it("ponad 990 nieudanych w przebiegu nie zatrzymuje kolejki (limit 1000 wierszy na zapytanie)", async () => {
    const failed = Array.from({ length: 995 }, (_, i) => `f${String(i).padStart(4, "0")}`);
    db.attendees = [...failed.map((id) => queued(id)), queued("z1"), queued("z2"), queued("z3")];
    expect(await lib.sendTicketBatch(ev, "https://x", failed)).toEqual({ sent: 3, failed: [], remaining: 995 });
    expect(mail.sent).toEqual(["z1@x.pl", "z2@x.pl", "z3@x.pl"]);
  });

  it("wiersz zajęty przez drugą kartę nie dostaje drugiego maila", async () => {
    db.attendees = [queued("a")];
    await Promise.all([lib.sendTicketBatch(ev, "https://x", []), lib.sendTicketBatch(ev, "https://x", [])]);
    expect(mail.sent).toEqual(["a@x.pl"]);
  });

  it("bilet dla jednej osoby: zatwierdzona dostaje, inna nie", async () => {
    db.attendees = [queued("a", { imported_at: null }), queued("p", { status: "pending" }), queued("o", { event_id: "inne" })];
    expect(await lib.resendTicket(ev, "https://x", "a")).toEqual({ ok: true });
    expect(db.attendees[0].ticket_sent_at).toBeTruthy();
    expect(await lib.resendTicket(ev, "https://x", "p")).toMatchObject({ ok: false });
    expect(await lib.resendTicket(ev, "https://x", "o")).toMatchObject({ ok: false });
    expect(mail.sent).toEqual(["a@x.pl"]);
  });

  it("bilet od organizatora dla osoby partnera: z nazwą partnera (jak z panelu partnera)", async () => {
    db.partners = [{ id: "p1", event_id: "ev", name: "Firma A" }, { id: "p2", event_id: "inne", name: "Obcy" }];
    db.attendees = [queued("a", { partner_id: "p1" }), queued("b", { partner_id: null }), queued("c", { partner_id: "p2" })];
    expect(await lib.resendTicket(ev, "https://x", "a")).toEqual({ ok: true });
    expect(await lib.resendTicket(ev, "https://x", "b")).toEqual({ ok: true });
    // Partner z innego wydarzenia nie podstawia nazwy.
    expect(await lib.resendTicket(ev, "https://x", "c")).toEqual({ ok: true });
    expect(mail.partnerNames).toEqual(["Firma A", undefined, undefined]);
  });

  it("bilet od organizatora na starej bazie (brak attendees.partner_id): wysyłka bez nazwy partnera", async () => {
    db.noPartnerColumn = true;
    db.attendees = [queued("a")];
    expect(await lib.resendTicket(ev, "https://x", "a")).toEqual({ ok: true });
    expect(mail.sent).toEqual(["a@x.pl"]);
    expect(mail.partnerNames).toEqual([undefined]);
  });

  it("logi nie zawierają adresu gościa", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    db.attendees = [queued("a")];
    mail.failFor.add("a@x.pl");
    await lib.sendTicketBatch(ev, "https://x", []);
    expect(JSON.stringify(log.mock.calls)).not.toContain("a@x.pl");
    log.mockRestore();
  });
});
