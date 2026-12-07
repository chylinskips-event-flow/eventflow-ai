import { describe, expect, it, vi } from "vitest";

// getCurrentAuthUser: tożsamość z podpisanego tokenu (getClaims); bez ważnego tokenu
// rozstrzyga serwer Auth (getUser).
vi.mock("react", async (orig) => ({ ...(await orig<typeof import("react")>()), cache: <T>(fn: T) => fn }));

const auth = {
  getClaims: vi.fn(),
  getUser: vi.fn(),
};
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => ({ auth }) }));

const { getCurrentAuthUser } = await import("../auth-user");

describe("getCurrentAuthUser", () => {
  it("ważny token: użytkownik z claims, bez zapytania do serwera Auth", async () => {
    auth.getClaims.mockResolvedValueOnce({ data: { claims: { sub: "u1", email: "a@b.pl" } }, error: null });
    expect(await getCurrentAuthUser()).toEqual({ id: "u1", email: "a@b.pl" });
    expect(auth.getUser).not.toHaveBeenCalled();
  });

  it("błąd weryfikacji tokenu → serwer Auth decyduje", async () => {
    auth.getClaims.mockResolvedValueOnce({ data: null, error: new Error("bad signature") });
    auth.getUser.mockResolvedValueOnce({ data: { user: null } });
    expect(await getCurrentAuthUser()).toBeNull();
    auth.getClaims.mockResolvedValueOnce({ data: null, error: null });
    auth.getUser.mockResolvedValueOnce({ data: { user: { id: "u2", email: null } } });
    expect(await getCurrentAuthUser()).toEqual({ id: "u2", email: null });
  });
});
