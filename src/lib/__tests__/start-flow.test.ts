import { describe, expect, it } from "vitest";
import { safeNextPath } from "@/lib/auth-callback";
import { startNextPath, startRedirectPath } from "@/lib/start-flow";

describe("ścieżka z cennika (/start)", () => {
  it("bez poprawnego pakietu wraca na cennik", () => {
    expect(startRedirectPath({ planKey: null, loggedIn: true, hasOrganization: true })).toBe("/cennik");
  });

  it("nowa osoba → konto, konto bez organizacji → onboarding, z organizacją → Pakiety w panelu", () => {
    expect(startRedirectPath({ planKey: "pro", loggedIn: false, hasOrganization: false })).toBe("/login?plan=pro");
    expect(startRedirectPath({ planKey: "pro", loggedIn: true, hasOrganization: false })).toBe("/onboarding?plan=pro");
    expect(startRedirectPath({ planKey: "pro", loggedIn: true, hasOrganization: true })).toBe("/admin/billing?plan=pro");
  });

  it("pakiet przechodzi przez link logowania (bezpieczna ścieżka w tej samej domenie)", () => {
    expect(startNextPath("business")).toBe("/start?plan=business");
    expect(startNextPath(null)).toBe("/admin");
    expect(safeNextPath(decodeURIComponent(encodeURIComponent(startNextPath("pro"))))).toBe("/start?plan=pro");
  });
});
