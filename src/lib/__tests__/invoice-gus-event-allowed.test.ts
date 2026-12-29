import { beforeEach, describe, expect, it, vi } from "vitest";

// Dla jakich wydarzeń działa „Pobierz dane z GUS”: płatne bilety albo dane do faktury przy zapisie.

const ctx = {
  event: null as Record<string, unknown> | null,
  unavailable: null as string | null,
  tickets: [] as { price: number }[],
  paid: true,
};
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => ({}) }));
vi.mock("@/lib/events", () => ({
  getEventBySlugForRegistration: async () => ctx.event,
  getRegistrationUnavailableReason: () => ctx.unavailable,
}));
vi.mock("@/lib/tickets", () => ({ getPublicTicketTypes: async () => ctx.tickets }));
vi.mock("@/lib/entitlements", () => ({ hasFeature: async () => ctx.paid }));

const { defaultIsEventAllowed } = await import("@/lib/invoice-gus-lookup");

beforeEach(() => {
  ctx.event = { id: "ev1", organization_id: "org1" };
  ctx.unavailable = null;
  ctx.tickets = [];
  ctx.paid = true;
});

describe("GUS — dozwolone wydarzenia", () => {
  it.each(["optional", "required"])("dane do faktury przy zapisie (%s): dozwolone bez biletów", async (mode) => {
    ctx.event!.registration_invoice = mode;
    expect(await defaultIsEventAllowed("konf")).toBe(true);
  });

  it("zamknięta rejestracja albo brak wydarzenia: odmowa mimo ustawienia", async () => {
    ctx.event!.registration_invoice = "required";
    ctx.unavailable = "Rejestracja zamknięta";
    expect(await defaultIsEventAllowed("konf")).toBe(false);
    ctx.event = null;
    expect(await defaultIsEventAllowed("konf")).toBe(false);
  });

  it("bez danych do faktury: jak dotąd decydują płatne bilety i plan", async () => {
    ctx.event!.registration_invoice = "off";
    expect(await defaultIsEventAllowed("konf")).toBe(false);
    ctx.tickets = [{ price: 5000 }];
    expect(await defaultIsEventAllowed("konf")).toBe(true);
    ctx.paid = false;
    expect(await defaultIsEventAllowed("konf")).toBe(false);
  });
});
