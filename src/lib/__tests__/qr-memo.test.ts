import { describe, expect, it, vi } from "vitest";

// Kody QR w panelu uczestnika (wejście i wizytówka): ten sam data-URL co QRCode.toDataURL z tymi samymi
// opcjami, ale rysowany raz na tekst + opcje (pamięć LRU procesu z limitem wpisów).

const real = await vi.importActual<typeof import("qrcode")>("qrcode");
const toDataURL = vi.fn((text: string, opts: object) => real.toDataURL(text, opts));
vi.mock("qrcode", () => ({ default: { toDataURL: (t: string, o: object) => toDataURL(t, o) } }));

const { qrDataUrl, qrMemoSizeForTests } = await import("@/components/checkin-qr");

describe("qrDataUrl", () => {
  it("wynik identyczny z QRCode.toDataURL; drugi raz bez rysowania", async () => {
    const opts = { width: 200, margin: 2, errorCorrectionLevel: "M" as const };
    const expected = await real.toDataURL("tok-1", opts);
    expect(await qrDataUrl("tok-1", opts)).toBe(expected);
    expect(await qrDataUrl("tok-1", opts)).toBe(expected);
    expect(toDataURL).toHaveBeenCalledTimes(1);
  });

  it("inne opcje (rozmiar, poziom korekcji) to osobny wpis", async () => {
    toDataURL.mockClear();
    await qrDataUrl("tok-2", { width: 96, margin: 2 });
    await qrDataUrl("tok-2", { width: 240, margin: 2 });
    await qrDataUrl("tok-2", { width: 96, margin: 2, errorCorrectionLevel: "M" });
    expect(toDataURL).toHaveBeenCalledTimes(3);
    expect(await qrDataUrl("tok-2", { width: 96, margin: 2 })).toBe(await real.toDataURL("tok-2", { width: 96, margin: 2 }));
  });

  it("pamięć ograniczona: najdawniej używany wpis wypada", async () => {
    toDataURL.mockClear();
    toDataURL.mockImplementation(async (text: string) => `data:${text}`);
    const opts = { width: 10, margin: 0 };
    await qrDataUrl("najstarszy", opts);
    for (let i = 0; i < 600; i++) await qrDataUrl(`t-${i}`, opts);
    expect(qrMemoSizeForTests()).toBe(500);
    toDataURL.mockClear();
    await qrDataUrl("t-599", opts); // świeży — z pamięci
    expect(toDataURL).not.toHaveBeenCalled();
    await qrDataUrl("najstarszy", opts); // wypadł — rysowany ponownie
    expect(toDataURL).toHaveBeenCalledTimes(1);
  });
});
