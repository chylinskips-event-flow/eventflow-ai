import { describe, expect, it } from "vitest";
import { isHoneypotFilled, needLabel, parseInquiry } from "@/lib/sales-inquiry";

function form(values: Record<string, string | string[]>) {
  const fd = new FormData();
  for (const [k, v] of Object.entries(values)) for (const x of Array.isArray(v) ? v : [v]) fd.append(k, x);
  return fd;
}

const base = { name: " Anna Nowak ", email: "Anna@Firma.PL", company: "Firma", consent: "on" };

describe("parseInquiry", () => {
  it("przycina pola, normalizuje e-mail i odrzuca nieznane wartości list", () => {
    const res = parseInquiry(
      form({ ...base, plan: "enterprise", attendees: "300–1000", events_per_year: "999", needs: ["white_label", "hack", "white_label"] }),
      ["free", "enterprise"],
    );
    expect(res).toEqual({
      ok: true,
      data: {
        plan_key: "enterprise",
        name: "Anna Nowak",
        email: "anna@firma.pl",
        company: "Firma",
        phone: null,
        attendees: "300–1000",
        events_per_year: null,
        needs: ["white_label"],
        message: null,
      },
    });
  });

  it("nieznany pakiet → null", () => {
    const res = parseInquiry(form({ ...base, plan: "gold" }), ["enterprise"]);
    expect(res.ok && res.data.plan_key).toBeNull();
  });

  it.each([
    [{ ...base, name: "" }, "name"],
    [{ ...base, email: "zly-adres" }, "email"],
    [{ ...base, company: "  " }, "company"],
    [{ name: "A", email: "a@b.pl", company: "F" }, "consent"],
  ])("wymagane pole → błąd z nazwą pola (%#)", (values, field) => {
    const res = parseInquiry(form(values as Record<string, string>), []);
    expect(res.ok).toBe(false);
    expect(!res.ok && res.field).toBe(field);
  });
});

describe("pomocnicze", () => {
  it("pułapka na boty", () => {
    expect(isHoneypotFilled(form({ website: "http://spam" }))).toBe(true);
    expect(isHoneypotFilled(form({ website: "" }))).toBe(false);
    expect(isHoneypotFilled(form({}))).toBe(false);
  });

  it("etykieta potrzeby", () => {
    expect(needLabel("white_label")).toBe("Własna marka (white-label)");
    expect(needLabel("x")).toBe("x");
  });
});

describe("retencja zamkniętych zapytań", () => {
  it("usunięcie 12 miesięcy po zamknięciu", async () => {
    const { inquiryDeleteAfter, inquiryRetentionCutoff } = await import("@/lib/sales-inquiry");
    expect(inquiryDeleteAfter("2026-12-03T10:00:00Z").toISOString()).toBe("2027-12-03T10:00:00.000Z");
    expect(inquiryRetentionCutoff(new Date("2027-12-03T10:00:00Z")).toISOString()).toBe("2026-12-03T10:00:00.000Z");
  });
});
