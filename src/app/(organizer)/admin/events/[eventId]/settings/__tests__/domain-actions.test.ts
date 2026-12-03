import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

const EVENT = { id: "e1", organization_id: "o1", slug: "forum" };
const state = {
  event: EVENT as typeof EVENT | null,
  gate: true,
  configured: true,
  row: null as null | { event_id: string; domain: string; created_at: string; verified_at: string | null; last_checked_at: string | null },
  taken: null as null | { event_id: string },
  insertError: null as null | { code: string; message: string },
};
vi.mock("@/lib/events", () => ({ getOwnEvent: async () => state.event }));
vi.mock("@/lib/entitlements", () => ({
  featureGate: async () => (state.gate ? { ok: true } : { ok: false, message: "Własna domena — dostępne w pakiecie Enterprise." }),
}));

const addDomain = vi.fn<(d: string) => Promise<{ ok: boolean; alreadyExists?: true; error?: string }>>(async () => ({ ok: true }));
const removeDomain = vi.fn<(d: string) => Promise<{ ok: boolean }>>(async () => ({ ok: true }));
const getDomainDetails = vi.fn<(d: string) => Promise<unknown>>(async () => ({ inProject: true, verified: true, verification: [] }));
const verifyDomain = vi.fn<(d: string) => Promise<boolean>>(async () => true);
vi.mock("@/lib/vercel-domains", () => ({
  addDomain: (d: string) => addDomain(d),
  removeDomain: (d: string) => removeDomain(d),
  getDomainDetails: (d: string) => getDomainDetails(d),
  verifyDomain: (d: string) => verifyDomain(d),
  vercelDomainsConfigured: () => state.configured,
}));
const checkCustomDomain = vi.fn(async (row: { domain: string }) => ({
  domain: row.domain,
  state: "pending_dns",
  record: { type: "CNAME", name: "konferencja", value: "cname.vercel-dns.com" },
  verification: [],
  checkedAt: null,
}));
vi.mock("@/lib/custom-domain", () => ({
  getEventCustomDomain: async () => state.row,
  checkCustomDomain: (row: { domain: string }) => checkCustomDomain(row),
}));

const ops: { table: string; op: string; payload?: unknown }[] = [];
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    from: (table: string) => {
      const q = {
        select: () => q,
        eq: () => q,
        maybeSingle: async () => ({ data: state.taken, error: null }),
        insert: async (payload: unknown) => (ops.push({ table, op: "insert", payload }), { error: state.insertError }),
        delete: () => ({ eq: async () => (ops.push({ table, op: "delete" }), { error: null }) }),
      };
      return q;
    },
  }),
}));

const { connectCustomDomain, recheckCustomDomain, removeCustomDomain } = await import("../domain-actions");
const idle = { status: "idle" as const };
const form = (domain: string) => {
  const fd = new FormData();
  fd.set("domain", domain);
  return fd;
};

beforeEach(() => {
  Object.assign(state, { event: EVENT, gate: true, configured: true, row: null, taken: null, insertError: null });
  ops.length = 0;
  [addDomain, removeDomain, getDomainDetails, verifyDomain, checkCustomDomain].forEach((m) => m.mockClear());
  addDomain.mockImplementation(async () => ({ ok: true }));
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("connectCustomDomain", () => {
  it("dodaje znormalizowaną domenę do Vercela i bazy, zwraca rekord DNS", async () => {
    const res = await connectCustomDomain("e1", idle, form("https://Konferencja.Firma.pl/"));
    expect(res.status).toBe("success");
    expect(addDomain).toHaveBeenCalledWith("konferencja.firma.pl");
    expect(ops).toEqual([{ table: "event_custom_domains", op: "insert", payload: { event_id: "e1", domain: "konferencja.firma.pl" } }]);
    expect(res.view?.record.type).toBe("CNAME");
  });

  it("bez pakietu, poza produkcją, z błędną albo naszą domeną — bez wywołań Vercela", async () => {
    state.gate = false;
    expect((await connectCustomDomain("e1", idle, form("konferencja.firma.pl"))).message).toContain("Enterprise");
    state.gate = true;
    state.configured = false;
    expect((await connectCustomDomain("e1", idle, form("konferencja.firma.pl"))).message).toContain("produkcji");
    state.configured = true;
    expect((await connectCustomDomain("e1", idle, form("forum.eventro.pl"))).status).toBe("error");
    expect((await connectCustomDomain("e1", idle, form("nie domena"))).status).toBe("error");
    expect(addDomain).not.toHaveBeenCalled();
  });

  it("domena zajęta przez inne wydarzenie albo wydarzenie ma już domenę", async () => {
    state.taken = { event_id: "e2" };
    expect((await connectCustomDomain("e1", idle, form("konferencja.firma.pl"))).message).toContain("innego wydarzenia");
    state.taken = null;
    state.row = { event_id: "e1", domain: "a.firma.pl", created_at: "", verified_at: null, last_checked_at: null };
    expect((await connectCustomDomain("e1", idle, form("konferencja.firma.pl"))).message).toContain("odłącz");
    expect(addDomain).not.toHaveBeenCalled();
  });

  it("domena w innym projekcie Vercela (409, nie w naszym) → błąd bez zapisu", async () => {
    addDomain.mockResolvedValue({ ok: true, alreadyExists: true });
    getDomainDetails.mockResolvedValueOnce({ inProject: false });
    const res = await connectCustomDomain("e1", idle, form("konferencja.firma.pl"));
    expect(res.message).toContain("innym serwisie");
    expect(ops).toHaveLength(0);
  });

  it("wyścig o domenę przy zapisie (23505) → wycofanie z Vercela", async () => {
    state.insertError = { code: "23505", message: "dup" };
    const res = await connectCustomDomain("e1", idle, form("konferencja.firma.pl"));
    expect(res.message).toContain("innego wydarzenia");
    expect(removeDomain).toHaveBeenCalledWith("konferencja.firma.pl");
  });
});

describe("recheck / remove", () => {
  const row = { event_id: "e1", domain: "konferencja.firma.pl", created_at: "", verified_at: null, last_checked_at: null };

  it("ponowne sprawdzenie prosi o weryfikację, gdy domena czeka na TXT", async () => {
    state.row = row;
    getDomainDetails.mockResolvedValueOnce({ inProject: true, verified: false, verification: [] });
    const res = await recheckCustomDomain("e1");
    expect(verifyDomain).toHaveBeenCalledWith("konferencja.firma.pl");
    expect(res.view?.domain).toBe("konferencja.firma.pl");
  });

  it("odłączenie: Vercel, potem baza; błąd Vercela zostawia domenę", async () => {
    state.row = row;
    expect(await removeCustomDomain("e1")).toMatchObject({ status: "success", view: null });
    expect(ops).toEqual([{ table: "event_custom_domains", op: "delete" }]);
    ops.length = 0;
    removeDomain.mockResolvedValueOnce({ ok: false });
    expect((await removeCustomDomain("e1")).status).toBe("error");
    expect(ops).toHaveLength(0);
  });
});
