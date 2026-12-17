import { beforeEach, describe, expect, it, vi } from "vitest";

// Stan obecności dla paneli obsługi: trasa zamiast akcji serwera (akcje Next idą po kolei, więc
// odpytywanie blokowało skan). Uprawnienia jak w akcjach: link obsługi (token) albo organizator.

class TransientDbError extends Error {
  readonly code: string;
  constructor(code: string) {
    super(`[db] read failed: ${code}`);
    this.name = "TransientDbError";
    this.code = code;
  }
}

const T = "2026-12-17T09:00:00.000Z";
const state = {
  receptionEvent: null as null | { id: string },
  mealByToken: null as null | { meal: { id: string; event_id: string } },
  levelByToken: null as null | { level: { id: string; event_id: string } },
  ownEvent: null as null | { id: string },
  ownRoles: [] as Array<string | undefined>,
  eventMeal: null as null | { id: string; event_id: string },
  eventLevel: null as null | { id: string; event_id: string },
  fail: null as null | Error,
};
const calls: string[] = [];

vi.mock("@/lib/reception", () => ({
  getEventByReceptionToken: async () => state.receptionEvent,
  getReceptionPresence: async (eventId: string) => {
    calls.push(`reception:${eventId}`);
    if (state.fail) throw state.fail;
    return [["a1", T]];
  },
}));
vi.mock("@/lib/meals", () => ({
  getMealByToken: async () => state.mealByToken,
  getEventMeal: async () => state.eventMeal,
  getMealPresence: async (meal: { id: string }) => {
    calls.push(`meal:${meal.id}`);
    if (state.fail) throw state.fail;
    return [["a2", T]];
  },
}));
vi.mock("@/lib/access-levels", () => ({
  getAccessLevelByToken: async () => state.levelByToken,
  getEventAccessLevel: async () => state.eventLevel,
  getAccessPresence: async (level: { id: string }) => {
    calls.push(`access:${level.id}`);
    if (state.fail) throw state.fail;
    return [["a3", T]];
  },
}));
vi.mock("@/lib/events", () => ({
  getOwnEvent: async (_eventId: string, role?: string) => {
    state.ownRoles.push(role);
    return state.ownEvent;
  },
}));

const { POST } = await import("../route");
const { POST: EVENT_POST } = await import("../../../(participant)/e/[slug]/staff-presence/route");

async function post(body: unknown, raw = false) {
  const res = await POST(
    new Request("https://eventro.pl/api/staff-presence", {
      method: "POST",
      body: raw ? (body as string) : JSON.stringify(body),
    }),
  );
  return { status: res.status, cache: res.headers.get("cache-control"), body: await res.json() };
}

beforeEach(() => {
  state.receptionEvent = { id: "ev" };
  state.mealByToken = { meal: { id: "meal-1", event_id: "ev" } };
  state.levelByToken = { level: { id: "lvl-1", event_id: "ev" } };
  state.ownEvent = { id: "ev" };
  state.ownRoles = [];
  state.eventMeal = { id: "meal-1", event_id: "ev" };
  state.eventLevel = { id: "lvl-1", event_id: "ev" };
  state.fail = null;
  calls.length = 0;
});

describe("POST /api/staff-presence — link obsługi (token)", () => {
  it("aktywny link: pary [id, godzina], bez zapisu w pamięci podręcznej", async () => {
    expect(await post({ scope: "reception", token: "tok" })).toEqual({
      status: 200,
      cache: "no-store",
      body: { ok: true, present: [["a1", T]] },
    });
    expect((await post({ scope: "meal", token: "tok" })).body).toEqual({ ok: true, present: [["a2", T]] });
    expect((await post({ scope: "access", token: "tok" })).body).toEqual({ ok: true, present: [["a3", T]] });
    expect(calls).toEqual(["reception:ev", "meal:meal-1", "access:lvl-1"]);
  });

  it("wyłączony link: 200 z link_inactive i bez odczytu obecności", async () => {
    state.receptionEvent = null;
    state.mealByToken = null;
    state.levelByToken = null;
    for (const scope of ["reception", "meal", "access"]) {
      expect(await post({ scope, token: "tok" })).toEqual({
        status: 200,
        cache: "no-store",
        body: { ok: false, error: "link_inactive" },
      });
    }
    expect(calls).toEqual([]);
  });
});

describe("POST /api/staff-presence — panel organizatora", () => {
  it("z dostępem: recepcja sprawdza rolę „reception”, posiłek i wejście — organizatora", async () => {
    expect((await post({ scope: "reception", eventId: "ev" })).body).toEqual({ ok: true, present: [["a1", T]] });
    expect((await post({ scope: "meal", eventId: "ev", mealId: "meal-1" })).body).toEqual({
      ok: true,
      present: [["a2", T]],
    });
    expect((await post({ scope: "access", eventId: "ev", levelId: "lvl-1" })).body).toEqual({
      ok: true,
      present: [["a3", T]],
    });
    expect(state.ownRoles).toEqual(["reception", undefined, undefined]);
  });

  it("bez dostępu do wydarzenia: 403 forbidden, bez odczytu obecności", async () => {
    state.ownEvent = null;
    for (const body of [
      { scope: "reception", eventId: "ev" },
      { scope: "meal", eventId: "ev", mealId: "meal-1" },
      { scope: "access", eventId: "ev", levelId: "lvl-1" },
    ]) {
      expect(await post(body)).toEqual({ status: 403, cache: "no-store", body: { ok: false, error: "forbidden" } });
    }
    expect(calls).toEqual([]);
  });

  it("posiłek / wejście spoza tego wydarzenia: 403", async () => {
    state.eventMeal = null;
    state.eventLevel = null;
    expect((await post({ scope: "meal", eventId: "ev", mealId: "obcy" })).status).toBe(403);
    expect((await post({ scope: "access", eventId: "ev", levelId: "obce" })).status).toBe(403);
    expect(calls).toEqual([]);
  });
});

describe("POST /api/staff-presence — błędy", () => {
  it("niepoprawna treść: 400", async () => {
    const bad: unknown[] = [
      null,
      [],
      { scope: "inne", token: "tok" },
      { scope: "reception" },
      { scope: "reception", token: "" },
      { scope: "reception", token: 5 },
      { scope: "reception", token: "tok", eventId: "ev" },
      { scope: "meal", eventId: "ev" },
      { scope: "access", eventId: "ev", mealId: "meal-1" },
      { scope: "reception", token: "x".repeat(201) },
    ];
    for (const body of bad) expect((await post(body)).status).toBe(400);
    expect((await post("{nie json", true)).status).toBe(400);
    expect((await post("x".repeat(5000), true)).status).toBe(400);
    expect(calls).toEqual([]);
  });

  it("błąd bazy: 503 bez szczegółów (i bez tokenu w logu)", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    state.fail = new TransientDbError("57014");
    const res = await post({ scope: "reception", token: "sekretny-token" });
    expect(res).toEqual({ status: 503, cache: "no-store", body: { ok: false, error: "unavailable" } });
    state.fail = new Error("cokolwiek");
    expect((await post({ scope: "meal", eventId: "ev", mealId: "meal-1" })).status).toBe(503);
    const logged = JSON.stringify(warn.mock.calls);
    expect(logged).toContain("57014");
    expect(logged).not.toContain("sekretny-token");
    warn.mockRestore();
  });
});

describe("POST /e/{slug}/staff-presence — link obsługi w ścieżce wydarzenia (subdomena, własna domena)", () => {
  async function postEvent(body: unknown) {
    const res = await EVENT_POST(
      new Request("https://konferencja.example.pl/staff-presence", { method: "POST", body: JSON.stringify(body) }),
    );
    return { status: res.status, body: await res.json() };
  }

  it("token działa jak w /api/staff-presence", async () => {
    expect(await postEvent({ scope: "reception", token: "tok" })).toEqual({
      status: 200,
      body: { ok: true, present: [["a1", T]] },
    });
    state.mealByToken = null;
    expect((await postEvent({ scope: "meal", token: "tok" })).body).toEqual({ ok: false, error: "link_inactive" });
  });

  it("żądanie organizatora (bez tokenu) odrzucone — bez sprawdzania sesji i bez odczytu", async () => {
    expect((await postEvent({ scope: "reception", eventId: "ev" })).status).toBe(400);
    expect((await postEvent({ scope: "meal", eventId: "ev", mealId: "meal-1" })).status).toBe(400);
    expect(state.ownRoles).toEqual([]);
    expect(calls).toEqual([]);
  });
});
