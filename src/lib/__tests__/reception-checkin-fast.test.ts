import { beforeEach, describe, expect, it, vi } from "vitest";

// Luka 7: udany skan na recepcji to jedna podróż do bazy (warunkowy UPDATE zwraca osobę), wynik
// niesie id i godzinę wejścia dla panelu, a cofnięcie z błędem bazy nie udaje sukcesu.

type Row = Record<string, unknown>;
const db = {
  attendees: [] as Row[],
  queries: [] as string[],
  updateError: null as null | { message: string },
};

function builder() {
  const filters: ((r: Row) => boolean)[] = [];
  let payload: Row | null = null;
  let returning = false;
  const rows = () => db.attendees.filter((r) => filters.every((f) => f(r)));
  const run = async () => {
    db.queries.push(payload ? "update" : "select");
    if (payload) {
      if (db.updateError) return { data: null, error: db.updateError };
      const hit = rows();
      hit.forEach((r) => Object.assign(r, payload));
      return { data: returning ? hit.map((r) => ({ ...r })) : null, error: null };
    }
    return { data: rows(), error: null };
  };
  const b: Record<string, unknown> = {
    select: () => ((returning = payload !== null), b),
    update: (p: Row) => ((payload = p), b),
    eq: (c: string, v: unknown) => (filters.push((r) => r[c] === v), b),
    is: (c: string, v: unknown) => (filters.push((r) => (r[c] ?? null) === v), b),
    maybeSingle: async () => {
      db.queries.push("select");
      return { data: rows()[0] ? { ...rows()[0] } : null, error: null };
    },
    then: (done: (v: unknown) => unknown, fail?: (e: unknown) => unknown) => run().then(done, fail),
  };
  return b;
}

vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => ({ from: () => builder() }) }));

const reception = await import("@/lib/reception");

const AT = "2026-12-10T08:00:00.000Z";

beforeEach(() => {
  db.updateError = null;
  db.queries = [];
  db.attendees = [
    { id: "a1", event_id: "ev", first_name: "Ola", last_name: "Nowak", status: "approved", check_in_token: "qr-1", checked_in_at: null, checked_in_by: null },
    { id: "a2", event_id: "ev", first_name: "Jan", last_name: "Lis", status: "approved", check_in_token: "qr-2", checked_in_at: AT, checked_in_by: "staff" },
    { id: "a3", event_id: "ev", first_name: "Ewa", last_name: null, status: "pending", check_in_token: "qr-3", checked_in_at: null, checked_in_by: null },
    { id: "b1", event_id: "inne", first_name: "Obcy", last_name: null, status: "approved", check_in_token: "qr-b", checked_in_at: null, checked_in_by: null },
  ];
});

describe("recepcja: skan i meldowanie", () => {
  it("nowe wejście po QR: jedna podróż do bazy, wynik z id i godziną zapisu", async () => {
    const r = await reception.checkInByQr("ev", "qr-1", "staff");
    expect(db.queries).toEqual(["update"]);
    expect(r).toEqual({
      ok: true,
      name: "Ola Nowak",
      alreadyCheckedIn: false,
      attendeeId: "a1",
      checkedInAt: db.attendees[0].checked_in_at,
    });
    expect(typeof db.attendees[0].checked_in_at).toBe("string");
    expect(db.attendees[0].checked_in_by).toBe("staff");
  });

  it("nowe wejście po id: też jedna podróż", async () => {
    const r = await reception.checkInById("ev", "a1", "organizer");
    expect(db.queries).toEqual(["update"]);
    expect(r).toMatchObject({ ok: true, alreadyCheckedIn: false, attendeeId: "a1" });
    expect(db.attendees[0].checked_in_by).toBe("organizer");
  });

  it("już zameldowany: godzina pierwszego wejścia i id, bez nadpisania", async () => {
    const r = await reception.checkInByQr("ev", "qr-2", "organizer");
    expect(r).toEqual({ ok: true, name: "Jan Lis", alreadyCheckedIn: true, checkedInAt: AT, attendeeId: "a2" });
    expect(db.attendees[1]).toMatchObject({ checked_in_at: AT, checked_in_by: "staff" });
  });

  it("niezatwierdzony: bez zapisu", async () => {
    expect(await reception.checkInByQr("ev", "qr-3", "staff")).toEqual({ ok: false, error: "not_approved" });
    expect(db.attendees[2].checked_in_at).toBeNull();
  });

  it("kod z innego wydarzenia lub nieznany: not_found bez zapisu", async () => {
    expect(await reception.checkInByQr("ev", "qr-b", "staff")).toEqual({ ok: false, error: "not_found" });
    expect(await reception.checkInById("ev", "nie-ma", "staff")).toEqual({ ok: false, error: "not_found" });
    expect(db.attendees[3].checked_in_at).toBeNull();
  });
});

describe("recepcja: cofnięcie", () => {
  it("czyści godzinę i źródło wejścia", async () => {
    await reception.undoCheckIn("ev", "a2");
    expect(db.attendees[1]).toMatchObject({ checked_in_at: null, checked_in_by: null });
  });

  it("błąd bazy rzuca zamiast udawać sukces", async () => {
    db.updateError = { message: "boom" };
    await expect(reception.undoCheckIn("ev", "a2")).rejects.toThrow("Nie udało się cofnąć wejścia");
    expect(db.attendees[1].checked_in_at).toBe(AT);
  });
});
