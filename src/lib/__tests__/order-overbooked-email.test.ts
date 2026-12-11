import { describe, expect, it } from "vitest";
import { buildOrderOverbookedEmail, type OverbookedOrderInfo } from "@/lib/email/order-overbooked";

// Mail do organizatora o opłaconym zamówieniu bez biletu: treść zależna od przyczyny.

const base: OverbookedOrderInfo = {
  eventName: "Konf",
  buyerName: "Anna Nowak",
  buyerEmail: "anna@example.com",
  amount: 4999,
  currency: "PLN",
  sessionId: "p24_abc",
  p24OrderId: "123",
};

describe("buildOrderOverbookedEmail", () => {
  it("reason duplicate: własny temat, przyczyna i zalecenie", () => {
    const { subject, html } = buildOrderOverbookedEmail({ ...base, reason: "duplicate" });
    expect(subject).toBe("Płatność od osoby już zarejestrowanej: Konf");
    expect(html).toContain("Płatność od osoby już zarejestrowanej");
    expect(html).toContain("ma już aktywną rejestrację na to wydarzenie");
    expect(html).toContain("zwróć płatność w panelu Przelewy24 albo przypisz bilet ręcznie");
    expect(html).toContain("Bilet nie został wystawiony");
    expect(html).toContain("anna@example.com");
    expect(html).not.toContain("pula biletów");
  });

  it("pula i limit uczestników: dotychczasowe teksty bez zmian", () => {
    const pool = buildOrderOverbookedEmail(base);
    expect(pool.subject).toBe("Płatność bez wolnego miejsca: Konf");
    expect(pool.html).toContain("pula biletów została w tym czasie wyczerpana");
    expect(pool.html).toContain("zwiększ pulę i wystaw bilet ręcznie");

    const limit = buildOrderOverbookedEmail({ ...base, reason: "attendee_limit" });
    expect(limit.subject).toBe("Płatność bez wolnego miejsca: Konf");
    expect(limit.html).toContain("limit uczestników dostępny w Twoim planie");
    expect(limit.html).not.toContain("aktywną rejestrację");
  });
});
