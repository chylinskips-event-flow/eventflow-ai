import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getDomainConfig, getDomainDetails, verifyDomain } from "@/lib/vercel-domains";

const fetchMock = vi.fn();

beforeEach(() => {
  vi.stubEnv("VERCEL_API_TOKEN", "tok");
  vi.stubEnv("VERCEL_PROJECT_ID", "prj");
  vi.stubEnv("VERCEL_TEAM_ID", "team");
  vi.stubEnv("VERCEL_ENV", "production");
  vi.stubGlobal("fetch", fetchMock);
  fetchMock.mockReset();
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status });

describe("getDomainDetails", () => {
  it("domena w projekcie, niezweryfikowana — rekordy TXT", async () => {
    fetchMock.mockResolvedValue(
      json(200, { name: "konf.firma.pl", verified: false, verification: [{ type: "TXT", domain: "_vercel.firma.pl", value: "vc-domain-verify=x" }] }),
    );
    expect(await getDomainDetails("konf.firma.pl")).toEqual({
      inProject: true,
      verified: false,
      verification: [{ type: "TXT", domain: "_vercel.firma.pl", value: "vc-domain-verify=x" }],
    });
    expect(fetchMock.mock.calls[0][0]).toBe("https://api.vercel.com/v9/projects/prj/domains/konf.firma.pl?teamId=team");
  });
  it("404 → brak w projekcie; błąd → null", async () => {
    fetchMock.mockResolvedValueOnce(json(404, {}));
    expect(await getDomainDetails("x.pl")).toEqual({ inProject: false });
    fetchMock.mockResolvedValueOnce(json(500, {}));
    expect(await getDomainDetails("x.pl")).toBeNull();
  });
  it("Preview — bez wywołań API", async () => {
    vi.stubEnv("VERCEL_ENV", "preview");
    expect(await getDomainDetails("x.pl")).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe("getDomainConfig", () => {
  it("odczytuje misconfigured i zalecane rekordy (najniższy rank)", async () => {
    fetchMock.mockResolvedValue(
      json(200, {
        misconfigured: true,
        recommendedCNAME: [{ rank: 2, value: "old.vercel-dns.com." }, { rank: 1, value: "abc.vercel-dns-016.com." }],
        recommendedIPv4: [{ rank: 1, value: ["216.198.79.1"] }],
      }),
    );
    expect(await getDomainConfig("konf.firma.pl")).toEqual({ misconfigured: true, cname: "abc.vercel-dns-016.com", ipv4: "216.198.79.1" });
    expect(fetchMock.mock.calls[0][0]).toBe("https://api.vercel.com/v6/domains/konf.firma.pl/config?teamId=team");
  });
  it("misconfigured: false → poprawny DNS", async () => {
    fetchMock.mockResolvedValue(json(200, { misconfigured: false }));
    expect(await getDomainConfig("konf.firma.pl")).toEqual({ misconfigured: false, cname: null, ipv4: null });
  });
});

describe("verifyDomain", () => {
  it("POST verify; true tylko przy verified", async () => {
    fetchMock.mockResolvedValueOnce(json(200, { verified: true }));
    expect(await verifyDomain("konf.firma.pl")).toBe(true);
    expect(fetchMock.mock.calls[0][1]).toMatchObject({ method: "POST" });
    fetchMock.mockResolvedValueOnce(json(400, { error: { code: "missing_txt_record" } }));
    expect(await verifyDomain("konf.firma.pl")).toBe(false);
  });
});
