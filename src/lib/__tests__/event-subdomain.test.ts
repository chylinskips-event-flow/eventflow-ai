import { beforeEach, describe, expect, it, vi } from "vitest";

// Subdomena powstaje sama: brakującą w projekcie Vercel dodajemy, bez przełącznika dla organizatora.

const state = {
  configured: true,
  feature: true,
  statuses: [] as unknown[],
  add: { ok: true } as Record<string, unknown>,
  added: [] as string[],
};

vi.mock("@/lib/entitlements", () => ({ hasFeature: async () => state.feature }));
vi.mock("@/lib/vercel-domains", () => ({
  vercelDomainsConfigured: () => state.configured,
  getDomainStatus: async () => state.statuses.shift() ?? null,
  addDomain: async (h: string) => (state.added.push(h), state.add),
}));

const { ensureEventSubdomain, ensureEventSubdomainThrottled, readEventSubdomain, ENSURE_INTERVAL_MS } = await import("../event-subdomain");
const event = { slug: "sbca", status: "published", organization_id: "org" };

beforeEach(() => {
  state.configured = true;
  state.feature = true;
  state.statuses = [];
  state.add = { ok: true };
  state.added = [];
});

describe("ensureEventSubdomain", () => {
  it("brak w projekcie: dodaje i zwraca „aktywuje się”", async () => {
    state.statuses = ["missing", { name: "sbca.eventro.pl", verified: true }];
    expect(await ensureEventSubdomain(event)).toBe("activating");
    expect(state.added).toEqual(["sbca.eventro.pl"]);
  });

  it("już jest: nic nie dodaje, zwraca stan z Vercela", async () => {
    state.statuses = [{ name: "sbca.eventro.pl", verified: true }];
    expect(await ensureEventSubdomain(event)).toBe("active");
    state.statuses = [{ name: "sbca.eventro.pl", verified: false }];
    expect(await ensureEventSubdomain(event)).toBe("activating");
    expect(state.added).toEqual([]);
  });

  it("dodanie odrzucone albo domena dalej poza projektem: błąd", async () => {
    state.statuses = ["missing"];
    state.add = { ok: false, error: "limit" };
    expect(await ensureEventSubdomain(event)).toBe("error");
    state.statuses = ["missing", "missing"];
    state.add = { ok: true, alreadyExists: true };
    expect(await ensureEventSubdomain(event)).toBe("error");
  });

  it("nie dotyczy: szkic, pakiet bez subdomen, brak konfiguracji Vercela — bez wywołań", async () => {
    expect(await ensureEventSubdomain({ ...event, status: "draft" })).toBe("unknown");
    state.feature = false;
    expect(await ensureEventSubdomain(event)).toBe("unknown");
    state.feature = true;
    state.configured = false;
    expect(await ensureEventSubdomain(event)).toBe("unknown");
    expect(state.added).toEqual([]);
  });

  it("status niedostępny (błąd API): błąd, bez dodawania", async () => {
    state.statuses = [null];
    expect(await ensureEventSubdomain(event)).toBe("error");
    expect(state.added).toEqual([]);
  });
});

describe("readEventSubdomain", () => {
  it("tylko odczyt: brak w projekcie = missing, bez dodawania", async () => {
    state.statuses = ["missing"];
    expect(await readEventSubdomain(event)).toBe("missing");
    expect(state.added).toEqual([]);
  });
});

describe("ensureEventSubdomainThrottled", () => {
  it("najwyżej raz na 15 minut dla subdomeny; potem znowu", async () => {
    const ev = { ...event, slug: "throttle-test" };
    state.statuses = ["missing", { name: "throttle-test.eventro.pl", verified: false }];
    expect(await ensureEventSubdomainThrottled(ev, 1_000)).toBe("activating");
    expect(await ensureEventSubdomainThrottled(ev, 1_000 + ENSURE_INTERVAL_MS - 1)).toBeNull();
    state.statuses = [{ name: "throttle-test.eventro.pl", verified: true }];
    expect(await ensureEventSubdomainThrottled(ev, 1_000 + ENSURE_INTERVAL_MS)).toBe("active");
    expect(state.added).toEqual(["throttle-test.eventro.pl"]);
  });
});
