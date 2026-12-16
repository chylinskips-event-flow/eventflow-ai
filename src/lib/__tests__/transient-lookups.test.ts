import { beforeEach, describe, expect, it, vi } from "vitest";
import { createDbMock } from "@/lib/__tests__/helpers/db-mock";
import { isTransientDbError } from "@/lib/db-errors";

// Odczyty „czy to istnieje”: błąd bazy rzuca TransientDbError, brak wiersza nadal daje null.

const db = createDbMock();
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => db.client }));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => db.client }));

const { getAttendeeByContactCode } = await import("@/lib/contact-requests");
const { getPartnerByTokenAndEventSlug } = await import("@/lib/partners");
const DB_ERROR = () => ({ data: null, error: { code: "57014", message: "timeout" } });

beforeEach(() => db.reset());

describe("getAttendeeByContactCode", () => {
  it("błąd bazy → TransientDbError (strona pokaże „Spróbuj ponownie”, nie „Nieprawidłowy kod”)", async () => {
    db.results["attendees:select"] = DB_ERROR;
    const err = await getAttendeeByContactCode("CODE", "ev").catch((e) => e);
    expect(isTransientDbError(err)).toBe(true);
  });

  it("brak wiersza → null", async () => {
    await expect(getAttendeeByContactCode("CODE", "ev")).resolves.toBeNull();
  });
});

describe("getPartnerByTokenAndEventSlug", () => {
  it("błąd bazy → TransientDbError (nie „Nie znaleziono stoiska”)", async () => {
    db.results["partners:select"] = DB_ERROR;
    const err = await getPartnerByTokenAndEventSlug("tok", "expo").catch((e) => e);
    expect(isTransientDbError(err)).toBe(true);
  });

  it("brak wiersza → null; wiersz → partner bez osadzonego eventu", async () => {
    await expect(getPartnerByTokenAndEventSlug("tok", "expo")).resolves.toBeNull();
    db.results["partners:select"] = () => ({ data: { id: "p1", event_id: "ev", events: { slug: "expo" } }, error: null });
    await expect(getPartnerByTokenAndEventSlug("tok", "expo")).resolves.toEqual({ id: "p1", event_id: "ev" });
  });
});
