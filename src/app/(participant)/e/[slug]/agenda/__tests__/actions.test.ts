import { describe, it, expect, vi, beforeEach } from "vitest";
import { TRANSIENT_MESSAGE } from "@/lib/db-errors";

const revalidatePath = vi.fn();
vi.mock("next/cache", () => ({ revalidatePath }));

const ctx = {
  attendee: null as null | { id: string; event_id: string },
  attendeeError: false,
  event: null as null | { id: string; program_visible_from?: string | null },
  eventError: false,
  existing: null as null | { session_id: string },
  readError: null as null | { code: string },
  writeError: null as null | { code: string },
};

vi.mock("@/lib/attendee-session", async () => {
  const { TransientDbError } = await import("@/lib/db-errors");
  return {
    getCurrentAttendee: async () => {
      if (ctx.attendeeError) throw new TransientDbError("attendee", "57014");
      return ctx.attendee;
    },
  };
});
vi.mock("@/lib/events", async () => {
  const { TransientDbError } = await import("@/lib/db-errors");
  return {
    getEventBySlugForRegistration: async () => {
      if (ctx.eventError) throw new TransientDbError("event", "57014");
      return ctx.event;
    },
  };
});
vi.mock("@/lib/event-stages", () => ({ isProgramVisible: () => true }));

const ops: string[] = [];
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    from: () => {
      const b = {
        select: () => b,
        eq: () => b,
        maybeSingle: async () => ({ data: ctx.readError ? null : ctx.existing, error: ctx.readError }),
        insert: async () => {
          ops.push("insert");
          return { error: ctx.writeError };
        },
        delete: () => ({
          eq: () => ({
            eq: async () => {
              ops.push("delete");
              return { error: ctx.writeError };
            },
          }),
        }),
      };
      return b;
    },
  }),
}));

const { toggleAgendaItem } = await import("../actions");

beforeEach(() => {
  ops.length = 0;
  revalidatePath.mockClear();
  ctx.attendee = { id: "att1", event_id: "ev1" };
  ctx.attendeeError = false;
  ctx.event = { id: "ev1" };
  ctx.eventError = false;
  ctx.existing = null;
  ctx.readError = null;
  ctx.writeError = null;
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("toggleAgendaItem", () => {
  it("dodaje sesję, gdy jej nie ma w agendzie; usuwa, gdy jest", async () => {
    expect(await toggleAgendaItem("konf", "s1")).toEqual({ status: "success" });
    ctx.existing = { session_id: "s1" };
    expect(await toggleAgendaItem("konf", "s1")).toEqual({ status: "success" });
    expect(ops).toEqual(["insert", "delete"]);
    expect(revalidatePath).toHaveBeenCalled();
  });

  it("bez cookie uczestnika: „sesja wygasła” (zapytanie się udało)", async () => {
    ctx.attendee = null;
    const res = await toggleAgendaItem("konf", "s1");
    expect(res).toMatchObject({ status: "error", message: expect.stringMatching(/Sesja wygasła/) });
    expect(res.retryable).toBeFalsy();
    expect(ops).toHaveLength(0);
  });

  it("błąd bazy przy odczycie uczestnika → chwilowy problem, nie „sesja wygasła”", async () => {
    ctx.attendeeError = true;
    expect(await toggleAgendaItem("konf", "s1")).toEqual({
      status: "error",
      message: TRANSIENT_MESSAGE,
      retryable: true,
    });
    expect(ops).toHaveLength(0);
  });

  it("błąd odczytu agendy → chwilowy problem i ŻADNEGO zapisu (nie zgadujemy insert/delete)", async () => {
    ctx.readError = { code: "57014" };
    expect(await toggleAgendaItem("konf", "s1")).toEqual({
      status: "error",
      message: TRANSIENT_MESSAGE,
      retryable: true,
    });
    expect(ops).toHaveLength(0);
    expect(revalidatePath).not.toHaveBeenCalled();
  });

  it("błąd bazy przy odczycie wydarzenia → chwilowy problem, nie „sesja niedostępna”", async () => {
    ctx.eventError = true;
    expect(await toggleAgendaItem("konf", "s1")).toEqual({
      status: "error",
      message: TRANSIENT_MESSAGE,
      retryable: true,
    });
    expect(ops).toHaveLength(0);
  });

  it("brak wydarzenia / inne wydarzenie (zapytanie się udało): „sesja niedostępna”", async () => {
    ctx.event = null;
    expect(await toggleAgendaItem("konf", "s1")).toEqual({ status: "error", message: "Ta sesja nie jest jeszcze dostępna." });
    ctx.event = { id: "inne" };
    expect(await toggleAgendaItem("konf", "s1")).toEqual({ status: "error", message: "Ta sesja nie jest jeszcze dostępna." });
    expect(ops).toHaveLength(0);
  });
});
