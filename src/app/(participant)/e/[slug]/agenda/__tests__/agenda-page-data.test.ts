import { beforeEach, describe, expect, it, vi } from "vitest";

// Agenda: „moja agenda” startuje, gdy tylko znany jest uczestnik (równolegle z wydarzeniem),
// a kolejność decyzji się nie zmienia: brak uczestnika → przekierowanie (bez czytania agendy),
// błąd agendy → wyjątek (nie pusta agenda).

const ATTENDEE = { id: "att-1", event_id: "ev-1" };
const EVENT = { id: "ev-1", slug: "konf", timezone: "Europe/Warsaw", program_hidden: false };

const state = { attendee: ATTENDEE as typeof ATTENDEE | null, releaseEvent: () => {} };
const order: string[] = [];

vi.mock("@/lib/attendee-session", () => ({ getCurrentAttendee: async () => state.attendee }));
vi.mock("@/lib/public-event-cache", () => ({
  getPublicEventBySlug: () =>
    new Promise((resolve) => {
      state.releaseEvent = () => {
        order.push("event");
        resolve(EVENT);
      };
    }),
  getPublicSessions: async () => [],
}));
const agendaIds = vi.fn(async () => {
  order.push("agenda");
  return new Set<string>(["s1"]);
});
vi.mock("@/lib/agenda-items", () => ({ getAttendeeAgendaSessionIds: () => agendaIds() }));
vi.mock("next/headers", () => ({ headers: async () => new Headers({ host: "eventro.pl" }) }));
vi.mock("next/navigation", async (orig) => ({
  ...(await orig<typeof import("next/navigation")>()),
  redirect: (url: string) => {
    throw new Error(`REDIRECT ${url}`);
  },
}));

const page = await import("../page");

const call = () => page.default({ params: Promise.resolve({ slug: "konf" }), searchParams: Promise.resolve({}) });

beforeEach(() => {
  state.attendee = ATTENDEE;
  order.length = 0;
  agendaIds.mockClear();
});

describe("agenda: równoległe odczyty", () => {
  it("agenda uczestnika czytana przed zakończeniem odczytu wydarzenia", async () => {
    const pending = call();
    await vi.waitFor(() => expect(agendaIds).toHaveBeenCalled());
    state.releaseEvent();
    await pending;
    expect(order).toEqual(["agenda", "event"]);
  });

  it("brak uczestnika → przekierowanie, agenda nieczytana", async () => {
    state.attendee = null;
    await expect(call()).rejects.toThrow("REDIRECT");
    expect(agendaIds).not.toHaveBeenCalled();
  });

  it("błąd agendy → wyjątek (nie pusta agenda)", async () => {
    agendaIds.mockRejectedValueOnce(new Error("[db] agenda_items read failed: 57014"));
    const pending = call();
    await vi.waitFor(() => expect(agendaIds).toHaveBeenCalled());
    state.releaseEvent();
    await expect(pending).rejects.toThrow("agenda_items");
  });
});
