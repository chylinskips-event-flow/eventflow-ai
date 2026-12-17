import { beforeEach, describe, expect, it, vi } from "vitest";

// Recepcja: zapis wejścia tylko, gdy uczestnik nie jest jeszcze zameldowany (warunek w UPDATE).
// Ten sam kod QR zeskanowany naraz na kilku stanowiskach: jedno „zameldowano”, reszta „już był”.
// Atrapa klienta Supabase: odczyt i zapis są asynchroniczne, więc równoległe skany przeplatają się
// tak jak w prawdziwej bazie (oba odczyty widzą checked_in_at = null).

type Row = Record<string, unknown>;
const db = { attendees: [] as Row[], updateError: null as null | { message: string } };

function builder() {
  const filters: ((r: Row) => boolean)[] = [];
  let payload: Row | null = null;
  let returning = false;
  const rows = () => db.attendees.filter((r) => filters.every((f) => f(r)));
  const run = async () => {
    await Promise.resolve();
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
      await Promise.resolve();
      return { data: rows()[0] ? { ...rows()[0] } : null, error: null };
    },
    then: (done: (v: unknown) => unknown, fail?: (e: unknown) => unknown) => run().then(done, fail),
  };
  return b;
}

vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => ({ from: () => builder() }) }));

const reception = await import("@/lib/reception");

beforeEach(() => {
  db.updateError = null;
  db.attendees = [
    { id: "a1", event_id: "ev", first_name: "Ola", last_name: "Nowak", status: "approved", check_in_token: "qr-1", checked_in_at: null, checked_in_by: null },
  ];
});

describe("recepcja: równoległe skany tego samego kodu", () => {
  it("trzy stanowiska naraz: tylko jedno „zameldowano”, godzina pierwszego wejścia zostaje", async () => {
    const results = await Promise.all([
      reception.checkInByQr("ev", "qr-1", "staff"),
      reception.checkInByQr("ev", "qr-1", "staff"),
      reception.checkInById("ev", "a1", "organizer"),
    ]);
    const first = results.filter((r) => r.ok && !r.alreadyCheckedIn);
    const again = results.filter((r) => r.ok && r.alreadyCheckedIn);
    expect(first).toHaveLength(1);
    expect(again).toHaveLength(2);
    const at = db.attendees[0].checked_in_at;
    // Panel nanosi wynik na wiersz: id osoby i godzina zapisu także przy nowym wejściu.
    expect(first[0]).toMatchObject({ attendeeId: "a1", checkedInAt: at });
    for (const r of again) expect(r).toMatchObject({ alreadyCheckedIn: true, checkedInAt: at, attendeeId: "a1" });
  });

  it("drugi skan po pierwszym: „już zameldowany” bez nadpisania", async () => {
    await reception.checkInByQr("ev", "qr-1", "staff");
    const at = db.attendees[0].checked_in_at;
    const second = await reception.checkInByQr("ev", "qr-1", "organizer");
    expect(second).toMatchObject({ ok: true, alreadyCheckedIn: true, checkedInAt: at });
    expect(db.attendees[0].checked_in_by).toBe("staff");
  });

  it("błąd zapisu nie udaje sukcesu", async () => {
    db.updateError = { message: "boom" };
    await expect(reception.checkInByQr("ev", "qr-1", "staff")).rejects.toThrow("Nie udało się zapisać wejścia");
  });
});
