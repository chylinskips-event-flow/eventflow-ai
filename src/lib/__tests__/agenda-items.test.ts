import { describe, it, expect, vi, beforeEach } from "vitest";
import { isTransientDbError } from "@/lib/db-errors";

let result: { data: unknown; error: null | { code: string; message?: string } } = { data: [], error: null };
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    from: () => ({
      select: () => ({ eq: async () => result }),
    }),
  }),
}));

const { getAttendeeAgendaSessionIds } = await import("../agenda-items");

beforeEach(() => {
  result = { data: [], error: null };
});

describe("getAttendeeAgendaSessionIds", () => {
  it("zwraca zbiór session_id z agendy uczestnika", async () => {
    result = { data: [{ session_id: "s1" }, { session_id: "s2" }], error: null };
    expect(await getAttendeeAgendaSessionIds("att1")).toEqual(new Set(["s1", "s2"]));
  });

  it("pusta agenda (zapytanie się udało): pusty zbiór", async () => {
    result = { data: null, error: null };
    expect(await getAttendeeAgendaSessionIds("att1")).toEqual(new Set());
  });

  it("błąd bazy → TransientDbError, a nie pusta agenda", async () => {
    result = { data: null, error: { code: "57014", message: "canceling statement due to statement timeout" } };
    const err = await getAttendeeAgendaSessionIds("att1").catch((e: unknown) => e);
    expect(isTransientDbError(err)).toBe(true);
    // Komunikat bez treści zapytania — tylko nazwa odczytu i kod.
    expect(String((err as Error).message)).toBe("[db] agenda_items read failed: 57014");
  });
});
