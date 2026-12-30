import { describe, expect, it } from "vitest";
import { parseNoShowSettings } from "@/lib/no-show-settings";

function form(fields: Record<string, string>) {
  const fd = new FormData();
  for (const [k, v] of Object.entries(fields)) fd.set(k, v);
  return fd;
}

describe("parseNoShowSettings", () => {
  it("formularz bez pól sekcji: nic do zapisania (ustawienia zostają)", () => {
    expect(parseNoShowSettings(form({ name: "Forum" }))).toEqual({ ok: true, update: {} });
  });

  it("włączona opłata: kwota w groszach, dni i tryb faktury", () => {
    expect(
      parseNoShowSettings(
        form({ no_show_fee_enabled: "on", no_show_fee_net: "250,50", free_cancel_days: "3", registration_invoice: "required" }),
      ),
    ).toEqual({ ok: true, update: { no_show_fee_net: 25050, free_cancel_days: 3, registration_invoice: "required" } });
  });

  it("wyłączona opłata czyści kwotę, a liczby dni nie rusza", () => {
    expect(parseNoShowSettings(form({ no_show_fee_enabled: "", registration_invoice: "off" }))).toEqual({
      ok: true,
      update: { no_show_fee_net: null, registration_invoice: "off" },
    });
  });

  it("zła kwota, dni albo tryb: błąd z komunikatem", () => {
    const base = { no_show_fee_enabled: "on", no_show_fee_net: "250", free_cancel_days: "3" };
    for (const no_show_fee_net of ["", "abc", "0", "-5", "10001"]) {
      expect(parseNoShowSettings(form({ ...base, no_show_fee_net }))).toMatchObject({
        ok: false,
        message: expect.stringContaining("kwotę"),
      });
    }
    for (const free_cancel_days of ["", "0", "61", "1,5", "-1"]) {
      expect(parseNoShowSettings(form({ ...base, free_cancel_days }))).toMatchObject({
        ok: false,
        message: expect.stringContaining("dni"),
      });
    }
    expect(parseNoShowSettings(form({ registration_invoice: "zawsze" }))).toMatchObject({ ok: false });
  });
});
