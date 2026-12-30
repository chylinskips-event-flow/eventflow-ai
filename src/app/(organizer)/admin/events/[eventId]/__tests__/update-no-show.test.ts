import { beforeEach, describe, expect, it, vi } from "vitest";

// updateEvent: ustawienia opłaty za nieobecność nie kasują się przez formularz bez tych pól
// i nie psują zapisu, gdy baza nie ma jeszcze kolumn.

const own = { event: null as Record<string, unknown> | null };
const updates: Record<string, unknown>[] = [];

vi.mock("@/lib/events", () => ({ getOwnEvent: async () => own.event, parseLines: () => [] }));
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => {
    const b: Record<string, unknown> = {
      select: () => b,
      eq: () => b,
      update: (p: Record<string, unknown>) => (updates.push(p), b),
      maybeSingle: async () => ({ data: { slug: "forum-2027", status: "draft", organization_id: "o" }, error: null }),
      then: (done: (v: unknown) => unknown) => Promise.resolve({ data: null, error: null }).then(done),
    };
    return { from: () => b };
  },
}));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => ({}) }));
vi.mock("@/lib/event-slug", () => ({
  checkEventSlug: async () => ({ status: "available" }),
  recordEventSlugChange: vi.fn(),
  suggestEventSlug: vi.fn(),
  takenSlugMessage: () => "",
}));
vi.mock("@/lib/vercel-domains", () => ({ vercelDomainsConfigured: () => false }));
vi.mock("@/lib/custom-domain", () => ({ getEventCustomDomain: vi.fn() }));
vi.mock("@/lib/entitlements", () => ({ featureGate: async () => ({ ok: true }), hasFeature: async () => false }));
vi.mock("@/lib/orders", () => ({ getPaidOrderCount: async () => 0 }));
vi.mock("@/lib/public-event-tags", () => ({ invalidatePublicEvent: () => {} }));
vi.mock("@/lib/image-sanitize", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("next/navigation", () => ({ redirect: () => {} }));

const { updateEvent } = await import("../actions");

const BASE = {
  name: "Forum",
  slug: "forum-2027",
  starts_at: "2027-05-13T09:00",
  ends_at: "2027-05-13T17:00",
  timezone: "Europe/Warsaw",
};
const FEE = { no_show_fee_enabled: "on", no_show_fee_net: "250", free_cancel_days: "3", registration_invoice: "required" };
const NO_SHOW_COLUMNS = ["no_show_fee_net", "free_cancel_days", "registration_invoice"];

function save(fields: Record<string, string>) {
  const fd = new FormData();
  for (const [k, v] of Object.entries(fields)) fd.set(k, v);
  return updateEvent("e1", { status: "idle" }, fd);
}

beforeEach(() => {
  updates.length = 0;
  own.event = { id: "e1", slug: "forum-2027", no_show_fee_net: null, free_cancel_days: 3, registration_invoice: "off" };
});

describe("updateEvent — opłata za nieobecność", () => {
  it("zapisuje kwotę w groszach, dni i tryb faktury", async () => {
    expect(await save({ ...BASE, ...FEE })).toMatchObject({ status: "success" });
    expect(updates[0]).toMatchObject({ no_show_fee_net: 25000, free_cancel_days: 3, registration_invoice: "required" });
  });

  it("formularz bez tych pól nie zmienia ustawień", async () => {
    expect(await save(BASE)).toMatchObject({ status: "success" });
    for (const column of NO_SHOW_COLUMNS) expect(updates[0]).not.toHaveProperty(column);
  });

  it("baza bez kolumn: pozostałe ustawienia zapisują się jak dotąd", async () => {
    own.event = { id: "e1", slug: "forum-2027" };
    expect(await save({ ...BASE, ...FEE })).toMatchObject({ status: "success" });
    expect(updates[0]).toMatchObject({ name: "Forum" });
    for (const column of NO_SHOW_COLUMNS) expect(updates[0]).not.toHaveProperty(column);
  });

  it("błędna kwota: komunikat i brak zapisu", async () => {
    expect(await save({ ...BASE, ...FEE, no_show_fee_net: "dużo" })).toMatchObject({ status: "error" });
    expect(updates).toHaveLength(0);
  });
});
