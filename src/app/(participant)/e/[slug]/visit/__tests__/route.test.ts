import { beforeEach, describe, expect, it, vi } from "vitest";

// Statystyki odsłon: adres IP do dziennego skrótu odwiedzającego z tego samego helpera co limity.

const inserts: Record<string, unknown>[] = [];
const hashInputs: { ip: string }[] = [];

vi.mock("@/lib/public-event-cache", () => ({
  getPublicEventBySlug: async () => ({ id: "ev1", status: "published" }),
}));
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    from: () => ({
      insert: async (row: Record<string, unknown>) => {
        inserts.push(row);
        return { error: null };
      },
    }),
  }),
}));
vi.mock("@/lib/page-visits-core", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/page-visits-core")>();
  return {
    ...actual,
    visitorHash: (p: Parameters<typeof actual.visitorHash>[0]) => {
      hashInputs.push({ ip: p.ip });
      return actual.visitorHash(p);
    },
  };
});

const { POST } = await import("../route");
const { NextRequest } = await import("next/server");

function visit(headers: Record<string, string>) {
  return POST(
    new NextRequest("https://eventro.pl/e/konf/visit", {
      method: "POST",
      headers: { "user-agent": "Mozilla/5.0 (iPhone)", ...headers },
      body: JSON.stringify({ kind: "view", path: "/e/konf" }),
    }),
    { params: Promise.resolve({ slug: "konf" }) },
  );
}

beforeEach(() => {
  inserts.length = 0;
  hashInputs.length = 0;
});

describe("POST /e/[slug]/visit — adres IP", () => {
  it("x-vercel-forwarded-for ma pierwszeństwo przed x-forwarded-for", async () => {
    const res = await visit({ "x-vercel-forwarded-for": "7.7.7.7", "x-forwarded-for": "1.1.1.1, 10.0.0.1" });
    expect(res.status).toBe(204);
    expect(inserts).toHaveLength(1);
    expect(hashInputs).toEqual([{ ip: "7.7.7.7" }]);
  });

  it("bez nagłówka Vercela: x-real-ip, potem pierwszy wpis x-forwarded-for", async () => {
    await visit({ "x-real-ip": "6.6.6.6", "x-forwarded-for": "1.1.1.1" });
    await visit({ "x-forwarded-for": "1.1.1.1, 10.0.0.1" });
    expect(hashInputs).toEqual([{ ip: "6.6.6.6" }, { ip: "1.1.1.1" }]);
  });
});
