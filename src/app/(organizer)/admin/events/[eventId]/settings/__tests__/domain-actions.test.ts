import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

const EVENT = { id: "e1", organization_id: "o1", slug: "forum" };
const state = {
  event: EVENT as typeof EVENT | null,
  gate: true,
  configured: true,
  row: null as null | { event_id: string; domain: string; created_at: string; verified_at: string | null; last_checked_at: string | null },
  taken: null as null | { event_id: string; verified_at?: string | null; created_at?: string },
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
        // Po zapisie domeny akcja czyta świeży wiersz (z kodem do rekordu TXT).
        maybeSingle: async () => ({
          data: ops.some((o) => o.op === "insert" && o.table === table)
            ? { event_id: "e1", domain: "konferencja.firma.pl", created_at: "", verified_at: null, last_checked_at: null, ownership_token: "t", ownership_verified_at: null }
            : state.taken,
          error: null,
        }),
        insert: async (payload: unknown) => (ops.push({ table, op: "insert", payload }), { error: state.insertError }),
        delete: () => {
          ops.push({ table, op: "delete" });
          const chain: Record<string, unknown> = {
            eq: () => chain,
            is: () => chain,
            then: (done: (v: unknown) => unknown) => Promise.resolve({ error: null }).then(done),
          };
          return chain;
        },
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
    expect((await connectCustomDomain("e1", idle, form("konferencja.firma.pl"))).message).toContain("Odłącz");
    expect(addDomain).not.toHaveBeenCalled();
  });

  it("domena w innym projekcie Vercela (409, nie w naszym) → błąd, zapis wycofany", async () => {
    addDomain.mockResolvedValue({ ok: true, alreadyExists: true });
    getDomainDetails.mockResolvedValueOnce({ inProject: false });
    const res = await connectCustomDomain("e1", idle, form("konferencja.firma.pl"));
    expect(res.message).toContain("innym serwisie");
    expect(ops.map((o) => o.op)).toEqual(["insert", "delete"]);
  });

  it("domena platformy (już w naszym projekcie, bez wydarzenia) — nie da się jej przejąć", async () => {
    addDomain.mockResolvedValue({ ok: true, alreadyExists: true });
    getDomainDetails.mockResolvedValueOnce({ inProject: true, verified: true, verification: [] });
    const res = await connectCustomDomain("e1", idle, form("inna-marka.pl"));
    expect(res.status).toBe("error");
    expect(res.message).toContain("nie można podpiąć");
    expect(ops.map((o) => o.op)).toEqual(["insert", "delete"]);
    expect(removeDomain).not.toHaveBeenCalled();
  });

  it("wyścig o domenę przy zapisie (23505) → błąd bez wywołań Vercela", async () => {
    state.insertError = { code: "23505", message: "dup" };
    const res = await connectCustomDomain("e1", idle, form("konferencja.firma.pl"));
    expect(res.message).toContain("innego wydarzenia");
    expect(addDomain).not.toHaveBeenCalled();
    expect(removeDomain).not.toHaveBeenCalled();
  });

  it("niezweryfikowana domena innego wydarzenia sprzed ponad 7 dni zostaje zwolniona", async () => {
    state.taken = { event_id: "e2", verified_at: null, created_at: "2020-01-01T00:00:00Z" };
    addDomain.mockResolvedValue({ ok: true, alreadyExists: true });
    getDomainDetails.mockResolvedValueOnce({ inProject: true, verified: false, verification: [] });
    const res = await connectCustomDomain("e1", idle, form("konferencja.firma.pl"));
    expect(res.status).toBe("success");
    expect(ops.map((o) => o.op)).toEqual(["delete", "insert"]);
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
