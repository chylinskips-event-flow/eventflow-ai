import { describe, expect, it } from "vitest";
import { enabledOAuthProviders, isOAuthProvider } from "../oauth-providers";
import { failedLoginRedirectPath } from "../auth-callback";

describe("dostawcy logowania OAuth", () => {
  it("lista z AUTH_OAUTH_PROVIDERS: znani dostawcy, bez powtórzeń, „microsoft” = azure", () => {
    expect(enabledOAuthProviders(undefined)).toEqual([]);
    expect(enabledOAuthProviders("")).toEqual([]);
    expect(enabledOAuthProviders("google, Azure ,google")).toEqual(["google", "azure"]);
    expect(enabledOAuthProviders("microsoft,github")).toEqual(["azure"]);
  });

  it("tylko obsługiwani dostawcy", () => {
    expect(isOAuthProvider("google")).toBe(true);
    expect(isOAuthProvider("github")).toBe(false);
    expect(isOAuthProvider("toString")).toBe(false);
  });
});

describe("powrót z błędem logowania", () => {
  it("błąd dostawcy → komunikat na /login; partner jak dotąd", () => {
    expect(failedLoginRedirectPath("/admin", true)).toBe("/login?blad=sso");
    expect(failedLoginRedirectPath("/admin")).toBe("/login");
    expect(failedLoginRedirectPath("/partner/x", true)).toBe("/partner/login?error=link");
  });
});
