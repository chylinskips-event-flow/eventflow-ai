import { beforeEach, describe, expect, it, vi } from "vitest";

// Lista uczestników organizatora: uprawnienie przez getOwnEvent, odczyt przez service_role
// (bez polityki RLS liczonej per wiersz) i tylko kolumny potrzebne liście — bez tokenów.

const own = { event: null as null | Record<string, unknown> };
const selects: { table: string; cols: string; filters: [string, unknown][] }[] = [];
const rows = { attendees: [] as Record<string, unknown>[] };

function builder(table: string) {
  const call = { table, cols: "", filters: [] as [string, unknown][] };
  selects.push(call);
  const b = {
    select: (cols: string) => ((call.cols = cols), b),
    eq: (c: string, v: unknown) => (call.filters.push([c, v]), b),
    gt: () => b,
    order: () => b,
    limit: () => b,
    then: (res: (v: unknown) => unknown, rej?: (e: unknown) => unknown) =>
      Promise.resolve({ data: rows.attendees, error: null }).then(res, rej),
  };
  return b;
}

const serverClient = vi.fn();
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => ({ from: builder }) }));
vi.mock("@/lib/supabase/server", () => ({ createClient: serverClient }));
vi.mock("@/lib/events", () => ({ getOwnEvent: vi.fn(async () => own.event) }));

const { getEventAttendees } = await import("@/lib/attendees");
const { getOwnEvent } = await import("@/lib/events");

beforeEach(() => {
  selects.length = 0;
  own.event = { id: "event-a", organization_id: "org-a" };
  rows.attendees = [
    { id: "a1", status: "approved", created_at: "2026-12-01T10:00:00Z" },
    { id: "a2", status: "pending", created_at: "2026-12-02T10:00:00Z" },
  ];
});

describe("getEventAttendees", () => {
  it("bez dostępu do wydarzenia: pusta lista i żadnego odczytu uczestników", async () => {
    own.event = null;
    expect(await getEventAttendees("event-a")).toEqual([]);
    expect(selects).toHaveLength(0);
    expect(getOwnEvent).toHaveBeenCalledWith("event-a");
  });

  it("czyta przez service_role tylko uczestników tego wydarzenia, najnowsze na górze", async () => {
    const list = await getEventAttendees("event-a");
    expect(list.map((a) => a.id)).toEqual(["a2", "a1"]);
    expect(selects[0].table).toBe("attendees");
    expect(selects[0].filters).toContainEqual(["event_id", "event-a"]);
    expect(serverClient).not.toHaveBeenCalled();
  });

  it("tylko kolumny listy — bez tokenów QR/check-in, kodu kontaktu i pól profilu", async () => {
    await getEventAttendees("event-a");
    const cols = selects[0].cols.split(",").map((c) => c.trim());
    expect(cols).not.toContain("*");
    for (const secret of ["qr_code_token", "check_in_token", "contact_code", "interests", "goal"]) {
      expect(cols).not.toContain(secret);
    }
    expect(cols).toEqual(
      expect.arrayContaining(["id", "first_name", "last_name", "email", "company", "job_title", "avatar_url", "status", "checked_in_at", "ticket_sent_at", "imported_at", "created_at"]),
    );
  });
});
