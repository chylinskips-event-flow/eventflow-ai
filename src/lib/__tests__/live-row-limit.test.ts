import { beforeEach, describe, expect, it, vi } from "vitest";
import { createPgFake, fakeId, type FakeRow } from "@/lib/__tests__/helpers/pg-fake";
import { isTransientDbError } from "@/lib/db-errors";

// Limit 1000 wierszy PostgREST po stronie uczestnika: kontakty, follow-up, mixer, dopasowania —
// odczyty stronami po id zwracają komplet, a błąd bazy rzuca zamiast „brak danych”.

const db = createPgFake();
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => db.client }));
vi.mock("@anthropic-ai/sdk", () => ({ default: class {} }));
const attendee = { current: null as null | { id: string; event_id: string } };
vi.mock("@/lib/attendee-session", () => ({ getCurrentAttendee: async () => attendee.current }));
vi.mock("@/lib/events", () => ({ getOwnEvent: async () => ({ id: EVENT }) }));
vi.mock("@/lib/staff-link", () => ({ isEventOpenForStaff: () => true }));

const { getEventFollowupRecipients, getContactSections, getContactStatesForEvent } = await import(
  "@/lib/contact-requests"
);
const { getMixerForAttendee } = await import("@/lib/mixer/participant");
const { getMixerPlan, getMixerParticipants } = await import("@/lib/mixer/getters");
const { getTopMatches } = await import("@/lib/matchmaking");

const EVENT = "e-1";
const party = (id: string) => ({
  id,
  first_name: id,
  last_name: "X",
  company: null,
  job_title: null,
  avatar_url: null,
  email: `${id}@example.test`,
  status: "approved",
});

beforeEach(() => {
  db.reset();
  attendee.current = null;
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("kontakty", () => {
  it("follow-up: 1500 zaakceptowanych kontaktów — każdy adresat dostaje komplet", async () => {
    // Każdy z 1500 uczestników ma jeden kontakt z HUB-em: HUB powinien mieć 1500 kontaktów.
    db.tables.contact_requests = Array.from({ length: 1500 }, (_, n) => ({
      id: fakeId("cr", n),
      event_id: EVENT,
      status: "accepted",
      requester_id: "hub",
      recipient_id: fakeId("a", n),
      requester_note: null,
      recipient_note: null,
      requester: party("hub"),
      recipient: party(fakeId("a", n)),
    }));
    const recipients = await getEventFollowupRecipients(EVENT);
    expect(recipients).toHaveLength(1501);
    expect(recipients.find((r) => r.id === "hub")?.contacts).toHaveLength(1500);
  });

  it("follow-up: błąd odczytu rzuca TransientDbError (cron nie wyśle niepełnej listy)", async () => {
    db.errors.contact_requests = { code: "57014" };
    const err = await getEventFollowupRecipients(EVENT).catch((e) => e);
    expect(isTransientDbError(err)).toBe(true);
  });

  it("/contacts i /attendees: komplet 1200 próśb jednej osoby, najnowsze pierwsze", async () => {
    db.tables.contact_requests = Array.from({ length: 1200 }, (_, n) => ({
      id: fakeId("cr", n),
      event_id: EVENT,
      status: "accepted",
      requester_id: n % 2 ? "me" : fakeId("a", n),
      recipient_id: n % 2 ? fakeId("a", n) : "me",
      requester_note: null,
      recipient_note: null,
      created_at: new Date(Date.UTC(2026, 0, 1) + n * 1000).toISOString(),
      responded_at: null,
      requester: party(n % 2 ? "me" : fakeId("a", n)),
      recipient: party(n % 2 ? fakeId("a", n) : "me"),
    }));
    // Szum z innego eventu i cudze prośby.
    db.tables.contact_requests.push({ ...db.tables.contact_requests[0], id: "zz-1", event_id: "inny" });
    db.tables.contact_requests.push({ ...db.tables.contact_requests[0], id: "zz-2", requester_id: "x", recipient_id: "y" });

    const sections = await getContactSections(EVENT, "me");
    expect(sections.contacts).toHaveLength(1200);
    expect(sections.contacts[0].id).toBe(fakeId("cr", 1199));
    const states = await getContactStatesForEvent(EVENT, "me");
    expect(Object.keys(states)).toHaveLength(1200);
    expect(states[fakeId("a", 0)]).toEqual({ kind: "accepted" }); // najstarszy też jest
  });
});

describe("mixer: 150 uczestników × 8 rund = 1200 przydziałów", () => {
  const MIXER = "m-1";
  function seedMixer() {
    db.tables.mixers = [
      {
        id: MIXER, name: "Mixer", event_id: EVENT, status: "running", rounds_count: 8, round_minutes: 10,
        break_minutes: 0, break_after_round: null, updated_at: "2026-12-01T10:00:00Z", created_at: "2026-12-01T09:00:00Z",
      },
    ];
    db.tables.mixer_participants = Array.from({ length: 150 }, (_, n) => ({
      id: fakeId("p", n),
      mixer_id: MIXER,
      attendee_id: n === 0 ? "att-me" : fakeId("a", n),
      display_name: `Osoba ${n}`,
      company: null,
      status: "active",
      // Osadzony mixer (mixers!inner) — atrapa nie robi złączeń, a filtry po mixers.* czytają płaskie pola.
      mixers: db.tables.mixers[0],
      "mixers.status": "running",
      "mixers.event_id": EVENT,
    }));
    // Stół = n % 30 (5 osób przy stole), co rundę przesunięty. id rośnie z rundą — ostatnie rundy
    // leżą poza pierwszymi 1000 wierszy.
    db.tables.mixer_assignments = [];
    db.tables.mixer_icebreakers = [];
    for (let round = 1; round <= 8; round++) {
      for (let n = 0; n < 150; n++) {
        db.tables.mixer_assignments.push({
          id: fakeId(`as-${round}`, n),
          mixer_id: MIXER,
          round_number: round,
          table_number: (n + round) % 30,
          participant_id: fakeId("p", n),
        });
      }
      for (let t = 0; t < 30; t++) {
        db.tables.mixer_icebreakers.push({
          id: fakeId(`ib-${round}`, t), mixer_id: MIXER, round_number: round, table_number: t, question: `P${round}/${t}`, is_custom: false,
        });
      }
    }
    db.tables.mixer_rounds = [];
  }

  it("uczestnik: w ostatniej rundzie widzi wszystkich 4 współbiesiadników", async () => {
    seedMixer();
    attendee.current = { id: "att-me", event_id: EVENT };
    const data = await getMixerForAttendee("slug");
    expect(data?.rounds).toHaveLength(8);
    for (const r of data!.rounds) {
      expect(r.tablemates).toHaveLength(4);
      expect(r.question).toBe(`P${r.roundNumber}/${r.tableNumber}`);
    }
  });

  it("organizator: plan ma wszystkie 8 rund po 30 stołów", async () => {
    seedMixer();
    const plan = await getMixerPlan(MIXER, EVENT);
    expect(plan.map((r) => r.roundNumber)).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
    for (const r of plan) {
      expect(r.tables).toHaveLength(30);
      expect(r.tables.reduce((s, t) => s + t.participants.length, 0)).toBe(150);
    }
  });

  it("organizator: błąd odczytu planu rzuca zamiast pokazać pusty plan", async () => {
    seedMixer();
    db.errors.mixer_assignments = { code: "57014" };
    const err = await getMixerPlan(MIXER, EVENT).catch((e) => e);
    expect(isTransientDbError(err)).toBe(true);
  });

  it("lista uczestników mixera: komplet ponad 1000, po polsku alfabetycznie", async () => {
    db.tables.mixer_participants = Array.from({ length: 1100 }, (_, n) => ({
      id: fakeId("p", n),
      mixer_id: MIXER,
      display_name: n === 1099 ? "Łucja" : n === 1098 ? "Zenon" : `Anna ${String(n).padStart(4, "0")}`,
      company: null,
      status: "active",
    }));
    const list = await getMixerParticipants(MIXER, EVENT);
    expect(list).toHaveLength(1100);
    expect(list.slice(-2).map((p) => p.display_name)).toEqual(["Łucja", "Zenon"]);
  });
});

describe("dopasowania", () => {
  it("najlepsze dopasowanie spoza pierwszych 1000 kandydatów też jest brane pod uwagę", async () => {
    const base = (id: string, over: FakeRow = {}): FakeRow => ({
      id,
      event_id: EVENT,
      status: "approved",
      networking_visible: true,
      interests: [],
      industry: null,
      goal: null,
      ...over,
    });
    db.tables.attendees = [
      base("self", { interests: ["AI", "SaaS", "HR"], industry: "IT", goal: "networking" }),
      ...Array.from({ length: 2500 }, (_, n) => base(fakeId("a", n), { interests: n % 3 ? [] : ["HR"] })),
    ];
    // Najlepszy kandydat ma najwyższe id (poza pierwszą stroną).
    db.tables.attendees.push(base("zz-best", { interests: ["AI", "SaaS", "HR"], industry: "IT", goal: "networking" }));
    db.tables.attendees.push(base("zz-hidden", { interests: ["AI", "SaaS", "HR"], industry: "IT", networking_visible: false }));

    const top = await getTopMatches(EVENT, "self", 3);
    expect(top[0].attendee.id).toBe("zz-best");
    expect(top[0].score).toBe(30 + 15 + 10);
    expect(top).toHaveLength(3);
    // Pełne profile tylko dla zwycięzców (a nie * dla tysięcy kandydatów).
    expect(top[0].attendee.event_id).toBe(EVENT);
  });

  it("błąd odczytu kandydatów rzuca (nie kasuje dopasowań jako „brak”)", async () => {
    db.tables.attendees = [{ id: "self", event_id: EVENT }];
    const realFrom = db.client.from;
    let n = 0;
    db.client.from = ((t: string) => {
      n += 1;
      if (n === 2) db.errors.attendees = { code: "57014" };
      return realFrom(t);
    }) as typeof realFrom;
    const err = await getTopMatches(EVENT, "self", 3).catch((e) => e);
    db.client.from = realFrom;
    expect(isTransientDbError(err)).toBe(true);
  });
});
