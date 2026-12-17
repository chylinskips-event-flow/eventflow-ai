import { beforeEach, describe, expect, it, vi } from "vitest";

// Dodatkowe wejścia (np. bankiet): uprawnienia, limit miejsc, skan jednego kodu QR, linki obsługi.
// Bez bazy: atrapa klienta Supabase; limit miejsc liczą funkcje SQL, więc rpc zwraca wynik z testu.

type Row = Record<string, unknown>;

const db = {
  tables: {} as Record<string, Row[]>,
  rpc: { name: "", args: {} as Row, result: null as unknown },
  failUpdate: false,
};

function builder(table: string) {
  const filters: ((r: Row) => boolean)[] = [];
  let action: "select" | "insert" | "update" | "delete" = "select";
  let payload: Row = {};
  let head = false;
  let returning = false;
  const rows = () => (db.tables[table] ?? []).filter((r) => filters.every((f) => f(r)));

  const run = () => {
    if (action === "insert") {
      (db.tables[table] ??= []).push({ ...payload });
      return { data: null, error: null };
    }
    if (action === "update") {
      if (db.failUpdate) return { data: null, error: { code: "57014" } };
      const hit = rows();
      hit.forEach((r) => Object.assign(r, payload));
      return { data: returning ? hit : null, error: null };
    }
    if (action === "delete") {
      const gone = new Set(rows());
      db.tables[table] = (db.tables[table] ?? []).filter((r) => !gone.has(r));
      return { data: null, error: null };
    }
    return head ? { count: rows().length, error: null } : { data: rows(), error: null };
  };

  const b: Record<string, unknown> = {
    select: (_cols?: string, opts?: { head?: boolean }) => {
      if (action === "update") returning = true;
      head = !!opts?.head;
      return b;
    },
    insert: (p: Row) => ((action = "insert"), (payload = p), b),
    update: (p: Row) => ((action = "update"), (payload = p), b),
    delete: () => ((action = "delete"), b),
    eq: (c: string, v: unknown) => (filters.push((r) => r[c] === v), b),
    in: (c: string, v: unknown[]) => (filters.push((r) => v.includes(r[c])), b),
    is: (c: string, v: unknown) => (filters.push((r) => (r[c] ?? null) === v), b),
    not: (c: string, _op: string, v: unknown) => (filters.push((r) => (r[c] ?? null) !== v), b),
    gt: (c: string, v: unknown) => (filters.push((r) => String(r[c]) > String(v)), b),
    order: () => b,
    limit: () => b,
    maybeSingle: async () => ({ data: rows()[0] ?? null, error: null }),
    then: (done: (v: unknown) => unknown) => Promise.resolve(run()).then(done),
  };
  return b;
}

vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    from: (t: string) => builder(t),
    rpc: async (name: string, args: Row) => {
      db.rpc.name = name;
      db.rpc.args = args;
      return { data: db.rpc.result, error: null };
    },
  }),
}));
const own = { event: null as null | Row };
vi.mock("@/lib/events", () => ({ getOwnEvent: async () => own.event }));
const revalidatePath = vi.fn();
const updateTag = vi.fn();
vi.mock("next/cache", () => ({
  revalidatePath: (...args: unknown[]) => revalidatePath(...args),
  updateTag: (tag: string) => updateTag(tag),
  revalidateTag: () => {},
}));

const access = await import("@/lib/access-levels");
const shared = await import("@/lib/access-levels-shared");
const organizer = await import("@/app/(organizer)/admin/events/[eventId]/access/actions");
const staff = await import("@/app/(participant)/e/[slug]/wejscie/[token]/actions");
const { POST: presencePost } = await import("@/app/api/staff-presence/route");

/** Stan obecności z trasy /api/staff-presence (panel odpytuje ją zamiast akcji serwera). */
async function presence(body: Row) {
  const res = await presencePost(
    new Request("https://eventro.pl/api/staff-presence", { method: "POST", body: JSON.stringify(body) }),
  );
  return { status: res.status, body: await res.json() };
}

const banquet = { id: "lvl-1", event_id: "event-a", name: "Bankiet", capacity: 2, access_token: "tok" };
const person = (id: string, over: Row = {}) => ({
  id,
  event_id: "event-a",
  first_name: "Żaneta",
  last_name: "Nowak",
  company: "Firma",
  email: `${id}@example.com`,
  status: "approved",
  check_in_token: `qr-${id}`,
  ...over,
});

beforeEach(() => {
  own.event = { id: "event-a", slug: "next-stop-lodz" };
  db.rpc = { name: "", args: {}, result: null };
  db.failUpdate = false;
  revalidatePath.mockClear();
  db.tables = {
    events: [{ id: "event-a", organization_id: "org-1", slug: "next-stop-lodz", name: "Next Stop", deleted_at: null }],
    event_suspensions: [],
    organization_suspensions: [],
    event_access_levels: [{ ...banquet }],
    attendees: [
      person("a1"),
      person("a2", { first_name: "Adam", last_name: "Abacki" }),
      person("a3", { status: "pending" }),
      person("b1", { event_id: "event-b" }),
    ],
    attendee_access: [
      { access_level_id: "lvl-1", attendee_id: "a1", checked_in_at: null, checked_in_by: null },
    ],
  };
});

describe("limit miejsc w formularzu", () => {
  it("puste pole = bez limitu, liczba >= 1, odrzuca tekst i zero", () => {
    expect(shared.parseCapacity("")).toEqual({ ok: true, value: null });
    expect(shared.parseCapacity(" 40 ")).toEqual({ ok: true, value: 40 });
    expect(shared.parseCapacity("0").ok).toBe(false);
    expect(shared.parseCapacity("-3").ok).toBe(false);
    expect(shared.parseCapacity("2.5").ok).toBe(false);
    expect(shared.parseCapacity("100001").ok).toBe(false);
  });

  it("etykieta: z limitem i lista otwarta, z poprawną odmianą", () => {
    expect(shared.capacityLabel(12, 40)).toBe("12 / 40 miejsc");
    expect(shared.capacityLabel(1, null)).toBe("1 osoba (bez limitu)");
    expect(shared.capacityLabel(3, null)).toBe("3 osoby (bez limitu)");
    expect(shared.capacityLabel(12, null)).toBe("12 osób (bez limitu)");
    expect(shared.capacityLabel(22, null)).toBe("22 osoby (bez limitu)");
  });
});

describe("wejście po kodzie QR", () => {
  it("osoba z dostępem wchodzi; drugi skan pokazuje godzinę pierwszego", async () => {
    const first = await access.checkInByQr(banquet, "qr-a1", "staff");
    const grant = db.tables.attendee_access[0];
    expect(grant.checked_in_by).toBe("staff");
    expect(typeof grant.checked_in_at).toBe("string");
    // attendeeId i godzina zapisu: panel zmienia wiersz u siebie, bez przeładowania listy.
    expect(first).toEqual({
      ok: true,
      name: "Żaneta Nowak",
      alreadyCheckedIn: false,
      attendeeId: "a1",
      checkedInAt: grant.checked_in_at,
    });

    const second = await access.checkInByQr(banquet, "qr-a1", "staff");
    expect(second).toEqual({
      ok: true,
      name: "Żaneta Nowak",
      alreadyCheckedIn: true,
      checkedInAt: grant.checked_in_at,
      attendeeId: "a1",
    });
  });

  it("osoba bez dostępu: komunikat z imieniem, nic się nie zapisuje", async () => {
    const result = await access.checkInByQr(banquet, "qr-a2", "staff");
    expect(result).toEqual({ ok: false, error: "no_access", name: "Adam Abacki" });
    expect(db.tables.attendee_access).toHaveLength(1);
  });

  it("niezatwierdzony i kod z innego wydarzenia są odrzucane", async () => {
    expect(await access.checkInByQr(banquet, "qr-a3", "staff")).toEqual({ ok: false, error: "not_approved" });
    expect(await access.checkInByQr(banquet, "qr-b1", "staff")).toEqual({ ok: false, error: "not_found" });
  });

  it("cofnięcie wejścia zostawia dostęp", async () => {
    await access.checkInById(banquet, "a1", "organizer");
    await access.undoCheckIn(banquet, "a1");
    expect(db.tables.attendee_access).toEqual([
      { access_level_id: "lvl-1", attendee_id: "a1", checked_in_at: null, checked_in_by: null },
    ]);
  });

  it("błąd zapisu cofnięcia rzuca (panel pokaże komunikat)", async () => {
    db.failUpdate = true;
    await expect(access.undoCheckIn(banquet, "a1")).rejects.toThrow();
    await expect(staff.staffUndoCheckIn("tok", "a1")).rejects.toThrow();
  });
});

describe("bez przeładowania strony", () => {
  it("skan, wpuszczenie z listy i cofnięcie nie wołają revalidatePath (obsługa i organizator)", async () => {
    await staff.staffCheckInByQr("tok", "qr-a1");
    await staff.staffUndoCheckIn("tok", "a1");
    await staff.staffCheckInById("tok", "a1");
    await organizer.organizerUndoCheckIn("event-a", "lvl-1", "a1");
    await organizer.organizerCheckInByQr("event-a", "lvl-1", "qr-a1");
    await organizer.organizerCheckInById("event-a", "lvl-1", "a2");
    await presence({ scope: "access", token: "tok" });
    await presence({ scope: "access", eventId: "event-a", levelId: "lvl-1" });
    expect(revalidatePath).not.toHaveBeenCalled();
  });

  it("nadanie dostępu nadal odświeża strony wejścia", async () => {
    db.rpc.result = { ok: true, granted: 1 };
    await organizer.grantAccessTo("event-a", "lvl-1", ["a2"]);
    expect(revalidatePath).toHaveBeenCalled();
  });

  it("stan wejść (trasa): tylko osoby, które weszły, na tym wejściu; wyłączony link = link_inactive", async () => {
    db.tables.attendee_access.push(
      { id: "g2", access_level_id: "lvl-1", attendee_id: "a2", checked_in_at: "2026-12-10T19:02:00.000Z" },
      { id: "g3", access_level_id: "lvl-2", attendee_id: "a1", checked_in_at: "2026-12-10T19:05:00.000Z" },
    );
    expect(await presence({ scope: "access", token: "tok" })).toEqual({
      status: 200,
      body: { ok: true, present: [["a2", "2026-12-10T19:02:00.000Z"]] },
    });
    expect(await presence({ scope: "access", eventId: "event-a", levelId: "lvl-1" })).toEqual({
      status: 200,
      body: { ok: true, present: [["a2", "2026-12-10T19:02:00.000Z"]] },
    });
    expect(await presence({ scope: "access", token: "zly-token" })).toEqual({
      status: 200,
      body: { ok: false, error: "link_inactive" },
    });
    own.event = null;
    expect(await presence({ scope: "access", eventId: "event-a", levelId: "lvl-1" })).toEqual({
      status: 403,
      body: { ok: false, error: "forbidden" },
    });
  });
});

describe("nadawanie dostępu", () => {
  it("przekazuje unikalne id do funkcji SQL i zwraca komunikat", async () => {
    db.rpc.result = { ok: true, granted: 2 };
    const result = await access.grantAccess(banquet, ["a1", "a2", "a2"]);
    expect(db.rpc).toMatchObject({ name: "grant_event_access", args: { p_level_id: "lvl-1", p_attendee_ids: ["a1", "a2"] } });
    expect(result).toEqual({ ok: true, message: "Nadano dostęp: 2 osoby." });
  });

  it("przekroczony limit: liczba wolnych miejsc albo brak miejsc", async () => {
    db.rpc.result = { ok: false, error: "capacity", remaining: 1 };
    expect(await access.grantAccess(banquet, ["a2", "x"])).toEqual({
      ok: false,
      error: "Wolnych miejsc: 1. Zaznacz mniej osób albo zwiększ limit.",
    });
    db.rpc.result = { ok: false, error: "capacity", remaining: 0 };
    const full = await access.grantAccess(banquet, ["a2"]);
    expect(full.ok).toBe(false);
    expect(!full.ok && full.error).toMatch(/Brak wolnych miejsc/);
  });

  it("pusta lista nie wywołuje bazy", async () => {
    expect(await access.grantAccess(banquet, [])).toEqual({ ok: false, error: "Zaznacz co najmniej jedną osobę." });
    expect(db.rpc.name).toBe("");
  });

  it("odebranie dostępu usuwa tylko wskazane osoby z tego wejścia", async () => {
    db.tables.attendee_access.push(
      { access_level_id: "lvl-1", attendee_id: "a2", checked_in_at: null },
      { access_level_id: "lvl-2", attendee_id: "a1", checked_in_at: null },
    );
    await access.revokeAccess(banquet, ["a1"]);
    expect(db.tables.attendee_access.map((g) => `${g.access_level_id}:${g.attendee_id}`)).toEqual([
      "lvl-1:a2",
      "lvl-2:a1",
    ]);
  });

  it("limitu nie da się zmniejszyć poniżej liczby osób z dostępem", async () => {
    db.rpc.result = { ok: false, error: "below_granted", granted: 5 };
    expect(await access.setAccessCapacity(banquet, "3")).toEqual({
      ok: false,
      error: "Dostęp ma już 5 osób. Limit nie może być mniejszy.",
    });
    db.rpc.result = { ok: true };
    expect(await access.setAccessCapacity(banquet, "")).toEqual({ ok: true });
    expect(db.rpc.args).toEqual({ p_level_id: "lvl-1", p_capacity: null });
  });
});

describe("listy", () => {
  it("lista obsługi: tylko zatwierdzeni z dostępem, alfabetycznie", async () => {
    db.tables.attendee_access = [
      { access_level_id: "lvl-1", attendee_id: "a1", checked_in_at: null, attendee: person("a1") },
      {
        access_level_id: "lvl-1",
        attendee_id: "a2",
        checked_in_at: "2026-12-10T19:02:00.000Z",
        attendee: person("a2", { first_name: "Adam", last_name: "Abacki" }),
      },
      { access_level_id: "lvl-1", attendee_id: "a3", checked_in_at: null, attendee: person("a3", { status: "pending" }) },
    ];
    const list = await access.getAccessAttendees(banquet);
    expect(list.map((a) => [a.id, a.redeemed_at])).toEqual([
      ["a2", "2026-12-10T19:02:00.000Z"],
      ["a1", null],
    ]);
  });

  it("wejścia z liczbą osób z dostępem i liczbą wejść", async () => {
    db.tables.event_access_levels.push({ id: "lvl-2", event_id: "event-a", name: "VIP", capacity: null, access_token: null });
    db.tables.attendee_access.push({ access_level_id: "lvl-1", attendee_id: "a2", checked_in_at: "2026-12-10T19:00:00Z" });
    const levels = await access.getEventAccessLevels("event-a");
    expect(levels.map((l) => [l.name, l.granted, l.checkedIn])).toEqual([
      ["Bankiet", 2, 1],
      ["VIP", 0, 0],
    ]);
  });

  it("wejścia, na które ktoś już wszedł, nie można usunąć", async () => {
    db.tables.attendee_access[0].checked_in_at = "2026-12-10T19:00:00Z";
    expect((await access.deleteAccessLevel(banquet)).ok).toBe(false);
    db.tables.attendee_access[0].checked_in_at = null;
    expect(await access.deleteAccessLevel(banquet)).toEqual({ ok: true });
    expect(db.tables.event_access_levels).toHaveLength(0);
  });
});

describe("dostęp do akcji", () => {
  it("link obsługi: wyłączony link albo usunięte wydarzenie = link_inactive", async () => {
    expect(await staff.staffCheckInByQr("tok", "qr-a1")).toMatchObject({ ok: true, alreadyCheckedIn: false });
    expect(await staff.staffCheckInByQr("zly-token", "qr-a1")).toEqual({ ok: false, error: "link_inactive" });
    db.tables.events[0].deleted_at = "2026-12-01T00:00:00Z";
    expect(await staff.staffCheckInByQr("tok", "qr-a1")).toEqual({ ok: false, error: "link_inactive" });
    await expect(staff.staffCheckInById("tok", "a1")).rejects.toThrow();
  });

  it("organizator innego wydarzenia nie nada dostępu ani nie wpuści", async () => {
    own.event = null;
    await expect(organizer.grantAccessTo("event-a", "lvl-1", ["a2"])).rejects.toThrow();
    await expect(organizer.organizerCheckInByQr("event-a", "lvl-1", "qr-a1")).rejects.toThrow();
    expect(await organizer.addAccessLevel("event-a", "Bankiet", "")).toEqual({
      ok: false,
      error: "Brak dostępu do wydarzenia.",
    });
  });

  it("wejście z innego wydarzenia nie jest widoczne pod cudzym id", async () => {
    await expect(organizer.grantAccessTo("event-b", "lvl-1", ["b1"])).rejects.toThrow();
  });

  it("dodanie wejścia waliduje nazwę i limit", async () => {
    expect(await organizer.addAccessLevel("event-a", "  ", "")).toEqual({ ok: false, error: "Podaj nazwę wejścia." });
    expect((await organizer.addAccessLevel("event-a", "Bankiet", "abc")).ok).toBe(false);
    expect(await organizer.addAccessLevel("event-a", " Gala ", "120")).toEqual({ ok: true });
    expect(db.tables.event_access_levels.at(-1)).toMatchObject({ event_id: "event-a", name: "Gala", capacity: 120 });
  });

  it("dodanie wejścia czyści cache wydarzenia (flaga „ma wejścia” w panelu uczestnika); błąd walidacji — nie", async () => {
    updateTag.mockClear();
    expect((await organizer.addAccessLevel("event-a", "  ", "")).ok).toBe(false);
    expect(updateTag).not.toHaveBeenCalled();
    expect(await organizer.addAccessLevel("event-a", "Gala", "")).toEqual({ ok: true });
    expect(updateTag).toHaveBeenCalledWith("public-event:event-a");
  });
});
