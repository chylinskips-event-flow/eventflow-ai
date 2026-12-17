import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createPostgrestFake, MAX_ROWS, uuid } from "./helpers/postgrest-fake";

// Luka 13: PostgREST oddaje najwyżej 1000 wierszy na zapytanie (po cichu). Recepcja, posiłki,
// wejścia, eksporty CSV i lista uczestników muszą zwracać komplet także przy kilku tysiącach osób.
// Atrapa bazy ucina każdy select do 1000 wierszy — jak produkcja.

const fake = createPostgrestFake();
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => fake.client }));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => fake.client }));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
const own = { event: null as null | Record<string, unknown> };
vi.mock("@/lib/events", () => ({ getOwnEvent: async () => own.event }));

const reception = await import("@/lib/reception");
const access = await import("@/lib/access-levels");
const meals = await import("@/lib/meals");
const leads = await import("@/lib/partner-leads");
const attendeesLib = await import("@/lib/attendees");
const attendeesCsv = await import("@/app/(organizer)/admin/events/[eventId]/raport/uczestnicy.csv/route");
const legacyLeadsCsv = await import("@/app/(organizer)/admin/events/[eventId]/partners/[partnerId]/leads.csv/route");
const { isTransientDbError } = await import("@/lib/db-errors");

const EVENT = "event-a";
const N = 2500;

/** Osoby w kolejności id odwrotnej do alfabetu — pierwsza strona po id to koniec alfabetu. */
const person = (i: number, over: Record<string, unknown> = {}) => ({
  id: uuid(i),
  event_id: EVENT,
  first_name: `Imię${String(i).padStart(5, "0")}`,
  last_name: `Nazwisko${String(N - i).padStart(5, "0")}`,
  company: "Firma",
  email: `p${i}@example.com`,
  job_title: null,
  status: "approved",
  checked_in_at: i % 2 === 0 ? "2026-12-10T08:00:00.000Z" : null,
  created_at: new Date(Date.UTC(2026, 10, 1) + i * 60_000).toISOString(),
  ...over,
});

const people = (n: number) => Array.from({ length: n }, (_, i) => person(i));

const csvLines = (csv: string) => csv.replace("﻿", "").split(/\r?\n/).filter((l) => l.length > 0);

afterEach(() => vi.restoreAllMocks());

beforeEach(() => {
  fake.reset();
  own.event = { id: EVENT, slug: "next-stop", timezone: "Europe/Warsaw", organization_id: "org-1" };
});

describe("recepcja", () => {
  it("lista ma komplet ponad 1000 zatwierdzonych, alfabetycznie, bez innych wydarzeń i statusów", async () => {
    fake.tables.attendees = [
      ...people(N),
      person(N + 1, { status: "pending" }),
      person(N + 2, { event_id: "event-b" }),
    ];
    const list = await reception.getReceptionList(EVENT);
    expect(list).toHaveLength(N);
    expect(new Set(list.map((a) => a.id)).size).toBe(N);
    // Ostatnia osoba w kolejności id jest pierwsza alfabetycznie.
    expect(list[0].id).toBe(uuid(N - 1));
    expect(list.at(-1)!.id).toBe(uuid(0));
    expect(list.filter((a) => a.checked_in_at).length).toBe(N / 2);
    // Każde zapytanie stronicowane: ≤ 1000 wierszy i porządek po id.
    const reads = fake.calls.filter((c) => c.table === "attendees");
    expect(reads.length).toBeGreaterThanOrEqual(3);
    expect(reads.every((c) => c.limit !== null && c.limit <= MAX_ROWS)).toBe(true);
  });

  it("polska kolejność liter; ta sama osoba (imię i nazwisko) w stałej kolejności po id", async () => {
    fake.tables.attendees = [
      person(1, { last_name: "Żak", first_name: "Anna" }),
      person(2, { last_name: "Łoś", first_name: "Jan" }),
      person(3, { last_name: "Lis", first_name: "Ewa" }),
      person(5, { last_name: "Nowak", first_name: "Jan" }),
      person(4, { last_name: "Nowak", first_name: "Jan" }),
      person(6, { last_name: "Ćma", first_name: "Olga" }),
      person(7, { last_name: "Cebula", first_name: "Ola" }),
    ];
    const list = await reception.getReceptionList(EVENT);
    expect(list.map((a) => a.last_name)).toEqual(["Cebula", "Ćma", "Lis", "Łoś", "Nowak", "Nowak", "Żak"]);
    expect(list.filter((a) => a.last_name === "Nowak").map((a) => a.id)).toEqual([uuid(4), uuid(5)]);
  });

  it("błąd bazy to nie pusta lista: TransientDbError", async () => {
    fake.tables.attendees = people(5);
    fake.failOn.add("attendees");
    const err = await reception.getReceptionList(EVENT).catch((e) => e);
    expect(isTransientDbError(err)).toBe(true);
  });

  it("stan obecności: komplet ponad 1000 obecnych, tylko obecni zatwierdzeni z tego wydarzenia", async () => {
    const M = 2 * N; // co druga osoba obecna → 2500 obecnych
    fake.tables.attendees = [
      ...people(M),
      person(M + 1, { status: "pending", checked_in_at: "2026-12-10T08:00:00.000Z" }),
      person(M + 2, { event_id: "event-b", checked_in_at: "2026-12-10T08:00:00.000Z" }),
    ];
    const present = await reception.getReceptionPresence(EVENT);
    expect(present).toHaveLength(M / 2);
    expect(new Set(present.map(([id]) => id)).size).toBe(M / 2);
    expect(present.every(([, at]) => at === "2026-12-10T08:00:00.000Z")).toBe(true);
    const reads = fake.calls.filter((c) => c.table === "attendees");
    expect(reads.length).toBeGreaterThanOrEqual(3);
    expect(reads.every((c) => c.limit !== null && c.limit <= MAX_ROWS)).toBe(true);
    // Filtr obecnych po stronie bazy — nie ciągniemy całej listy.
    expect(reads.every((c) => c.filters.some(([op, col]) => op === "not" && col === "checked_in_at"))).toBe(true);
  });

  it("stan obecności: błąd bazy rzuca TransientDbError", async () => {
    fake.tables.attendees = people(5);
    fake.failOn.add("attendees");
    const err = await reception.getReceptionPresence(EVENT).catch((e) => e);
    expect(isTransientDbError(err)).toBe(true);
  });
});

describe("dodatkowe wejścia", () => {
  const level = { id: "lvl-1", event_id: EVENT, name: "Bankiet", capacity: null, access_token: "tok" };
  const grant = (i: number, over: Record<string, unknown> = {}) => ({
    id: uuid(i, "a"),
    access_level_id: "lvl-1",
    attendee_id: uuid(i),
    checked_in_at: i < 1100 ? "2026-12-10T19:00:00.000Z" : null,
    attendee: person(i),
    ...over,
  });

  it("lista obsługi i liczniki: komplet ponad 1000 uprawnionych", async () => {
    fake.tables.event_access_levels = [{ ...level, created_at: "2026-12-01" }];
    fake.tables.attendee_access = Array.from({ length: 1500 }, (_, i) => grant(i));
    const list = await access.getAccessAttendees(level);
    expect(list).toHaveLength(1500);
    expect(list.filter((a) => a.redeemed_at).length).toBe(1100);

    const [summary] = await access.getEventAccessLevels(EVENT);
    expect(summary).toMatchObject({ granted: 1500, checkedIn: 1100 });
  });

  it("kandydaci: wszyscy zatwierdzeni i poprawny znacznik dostępu także za 1000. wierszem", async () => {
    fake.tables.attendees = people(1800);
    fake.tables.attendee_access = Array.from({ length: 1200 }, (_, i) => grant(i + 600));
    const candidates = await access.getGrantCandidates(level);
    expect(candidates).toHaveLength(1800);
    expect(candidates.filter((c) => c.granted)).toHaveLength(1200);
    expect(candidates.find((c) => c.id === uuid(1799))).toMatchObject({ granted: true });
    expect(candidates.find((c) => c.id === uuid(0))).toMatchObject({ granted: false });
  });

  it("stan wejść do synchronizacji panelu: komplet ponad 1000, tylko osoby, które weszły", async () => {
    fake.tables.attendee_access = Array.from({ length: 2500 }, (_, i) => grant(i, { checked_in_at: i < 2100 ? "2026-12-10T19:00:00.000Z" : null }));
    const present = await access.getAccessPresence(level);
    expect(present).toHaveLength(2100);
    expect(new Set(present.map(([id]) => id)).size).toBe(2100);
    expect(present).toContainEqual([uuid(2099), "2026-12-10T19:00:00.000Z"]);
    const reads = fake.calls.filter((c) => c.table === "attendee_access");
    expect(reads.length).toBeGreaterThanOrEqual(3);
    expect(reads.every((c) => c.limit !== null && c.limit <= MAX_ROWS)).toBe(true);
    // Filtr w bazie, nie w JS: zapytanie pobiera tylko wiersze z godziną wejścia.
    expect(reads.every((c) => c.filters.some(([op, col]) => op === "not" && col === "checked_in_at"))).toBe(true);
  });

  it("CSV listy uprawnionych ma wszystkie wiersze", async () => {
    fake.tables.attendee_access = Array.from({ length: 1500 }, (_, i) => grant(i));
    const lines = csvLines(await access.getAccessReportCsv(level, "Europe/Warsaw"));
    expect(lines).toHaveLength(1501);
  });

  it("odebranie dostępu wielu osobom idzie paczkami po 200 id", async () => {
    fake.tables.attendee_access = Array.from({ length: 450 }, (_, i) => grant(i));
    const result = await access.revokeAccess(level, fake.tables.attendee_access.map((g) => g.attendee_id as string));
    expect(result).toEqual({ ok: true });
    expect(fake.tables.attendee_access).toHaveLength(0);
    const deletes = fake.calls.filter((c) => c.op === "delete");
    expect(deletes).toHaveLength(3);
    for (const d of deletes) {
      const ids = d.filters.find(([op]) => op === "in")![2] as string[];
      expect(ids.length).toBeLessThanOrEqual(200);
    }
  });
});

describe("posiłki", () => {
  const lunch = { id: "meal-1", event_id: EVENT, name: "Lunch", access_token: "tok" };
  const redemption = (i: number) => ({
    id: uuid(i, "b"),
    meal_id: "meal-1",
    attendee_id: uuid(i),
    // Kolejność czasu odwrotna do id — CSV ma iść po czasie wydania.
    redeemed_at: new Date(Date.UTC(2026, 11, 10, 12) - i * 1000).toISOString(),
    attendee: person(i),
  });

  it("lista obsługi: wszyscy zatwierdzeni i wydania także za 1000. wydaniem", async () => {
    fake.tables.attendees = people(1500);
    fake.tables.meal_redemptions = Array.from({ length: 1200 }, (_, i) => redemption(i + 300));
    const list = await meals.getMealAttendees(lunch);
    expect(list).toHaveLength(1500);
    expect(list.filter((a) => a.redeemed_at)).toHaveLength(1200);
    expect(list.find((a) => a.id === uuid(1499))!.redeemed_at).not.toBeNull();
  });

  it("stan wydań do synchronizacji panelu: komplet ponad 1000, bez listy osób", async () => {
    fake.tables.meal_redemptions = [
      ...Array.from({ length: 2300 }, (_, i) => redemption(i)),
      { ...redemption(5000), meal_id: "meal-2" },
    ];
    const present = await meals.getMealPresence(lunch);
    expect(present).toHaveLength(2300);
    expect(new Set(present.map(([id]) => id)).size).toBe(2300);
    expect(present).toContainEqual([uuid(2299), redemption(2299).redeemed_at]);
    expect(fake.calls.some((c) => c.table === "attendees")).toBe(false);
    const reads = fake.calls.filter((c) => c.table === "meal_redemptions");
    expect(reads.length).toBeGreaterThanOrEqual(3);
    expect(reads.every((c) => c.limit !== null && c.limit <= MAX_ROWS)).toBe(true);
  });

  it("błąd odczytu stanu wydań rzuca (panel zostaje przy stanie lokalnym)", async () => {
    fake.failOn.add("meal_redemptions");
    const err = await meals.getMealPresence(lunch).catch((e) => e);
    expect(isTransientDbError(err)).toBe(true);
  });

  it("rozliczenie CSV: wszystkie wydania, w kolejności czasu", async () => {
    fake.tables.meal_redemptions = Array.from({ length: 1500 }, (_, i) => redemption(i));
    const lines = csvLines(await meals.getMealReportCsv(lunch, "Europe/Warsaw"));
    expect(lines).toHaveLength(1501);
    // Najwcześniejsze wydanie (najwyższy numer) pierwsze.
    expect(lines[1]).toContain(`Imię01499`);
    expect(lines.at(-1)).toContain(`Imię00000`);
  });

  it("błąd odczytu wydań nie pokazuje „nie wydano” — rzuca", async () => {
    fake.tables.attendees = people(3);
    fake.failOn.add("meal_redemptions");
    const err = await meals.getMealAttendees(lunch).catch((e) => e);
    expect(isTransientDbError(err)).toBe(true);
  });
});

describe("leady partnerów", () => {
  const consent = (i: number, partner = "p-1") => ({
    id: uuid(i, "c"),
    partner_id: partner,
    event_id: EVENT,
    attendee_id: uuid(i),
    withdrawn_at: null,
    given_at: new Date(Date.UTC(2026, 11, 10) + i * 1000).toISOString(),
    consent_version: "v1",
    attendees: person(i),
    partner_question_answers: [],
  });

  it("eksport i podgląd: komplet ponad 1000 zgód, od najnowszej", async () => {
    fake.tables.partner_lead_consents = [
      ...Array.from({ length: 1500 }, (_, i) => consent(i)),
      { ...consent(2000), withdrawn_at: "2026-12-11T00:00:00Z" },
    ];
    const list = await leads.getPartnerLeads("p-1");
    expect(list).toHaveLength(1500);
    expect(list[0].consentId).toBe(uuid(1499, "c"));
    expect(list.at(-1)!.consentId).toBe(uuid(0, "c"));
  });

  it("liczniki leadów i pytań do akceptacji per partner liczą wszystkie wiersze", async () => {
    fake.tables.partner_lead_consents = [
      ...Array.from({ length: 1300 }, (_, i) => consent(i, "p-1")),
      ...Array.from({ length: 200 }, (_, i) => consent(5000 + i, "p-2")),
    ];
    fake.tables.partner_questions = Array.from({ length: 1100 }, (_, i) => ({
      id: uuid(i, "d"),
      partner_id: i % 2 ? "p-1" : "p-2",
      event_id: EVENT,
      status: "pending",
    }));
    expect(await leads.getActiveLeadCounts(EVENT)).toEqual({ "p-1": 1300, "p-2": 200 });
    expect(await leads.getPendingQuestionCounts(EVENT)).toEqual({ "p-1": 550, "p-2": 550 });
  });

  it("błąd odczytu leadów nie daje pustego eksportu", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    fake.failOn.add("partner_lead_consents");
    const err = await leads.getPartnerLeads("p-1").catch((e) => e);
    expect(isTransientDbError(err)).toBe(true);
    expect(await leads.getActiveLeadCounts(EVENT)).toEqual({});
  });

  it("eksport leadów v1 (checkiny ze zgodą) organizatora ma wszystkie wiersze", async () => {
    fake.tables.partners = [{ id: "p-1", name: "Partner", event_id: EVENT }];
    fake.tables.checkins = Array.from({ length: 1500 }, (_, i) => ({
      id: uuid(i, "e"),
      partner_id: "p-1",
      lead_consent_given: true,
      attendees: person(i),
      lead_consents: [{ consented_at: "2026-12-10T10:00:00Z", consent_text_version: "v1" }],
    }));
    const res = await legacyLeadsCsv.GET(new Request("http://x"), {
      params: Promise.resolve({ eventId: EVENT, partnerId: "p-1" }),
    });
    expect(res.status).toBe(200);
    expect(csvLines(await res.text())).toHaveLength(1501);
  });
});

describe("lista uczestników organizatora", () => {
  it("komplet ponad 1000, najnowsze zgłoszenia na górze", async () => {
    fake.tables.attendees = [...people(N), person(N, { status: "pending" }), person(N + 1, { event_id: "event-b" })];
    const list = await attendeesLib.getEventAttendees(EVENT);
    expect(list).toHaveLength(N + 1);
    expect(list[0].id).toBe(uuid(N));
    expect(list.at(-1)!.id).toBe(uuid(0));
    expect(list.filter((a) => a.status === "approved")).toHaveLength(N);
  });

  it("eksport CSV uczestników ma wszystkie wiersze, alfabetycznie", async () => {
    fake.tables.attendees = people(N);
    const res = await attendeesCsv.GET(new Request("http://x"), { params: Promise.resolve({ eventId: EVENT }) });
    expect(res.status).toBe(200);
    const lines = csvLines(await res.text());
    expect(lines).toHaveLength(N + 1);
    expect(lines[1]).toContain(`Nazwisko00001`);
  });

  it("błąd bazy w eksporcie: 503 zamiast niepełnego pliku", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    fake.failOn.add("attendees");
    const res = await attendeesCsv.GET(new Request("http://x"), { params: Promise.resolve({ eventId: EVENT }) });
    expect(res.status).toBe(503);
  });
});
