import { describe, expect, it } from "vitest";
import { BRAND_PREVIEW_UPDATE, isPreviewImageUrl, parseBrandPreviewMessage } from "@/lib/brand-preview-message";

const ORIGIN = "https://eventro.pl";

describe("komunikaty podglądu Brandingu", () => {
  it("kolor i logo z panelu", () => {
    expect(
      parseBrandPreviewMessage({ type: BRAND_PREVIEW_UPDATE, color: "#AB12CD", logoUrl: `blob:${ORIGIN}/abc` }, ORIGIN),
    ).toEqual({ color: "#ab12cd", logoUrl: `blob:${ORIGIN}/abc` });
  });

  it("obcy typ i uszkodzone dane — odrzucone", () => {
    expect(parseBrandPreviewMessage({ type: "inny", color: "#000000" }, ORIGIN)).toBeNull();
    expect(parseBrandPreviewMessage(null, ORIGIN)).toBeNull();
    expect(parseBrandPreviewMessage("tekst", ORIGIN)).toBeNull();
  });

  it("zły kolor → kolory domyślne, niebezpieczny adres logo → bez logo", () => {
    expect(
      parseBrandPreviewMessage({ type: BRAND_PREVIEW_UPDATE, color: "red;}", logoUrl: "javascript:alert(1)" }, ORIGIN),
    ).toEqual({ color: null, logoUrl: null });
  });

  it("blob: tylko z tej samej domeny", () => {
    expect(isPreviewImageUrl(`blob:${ORIGIN}/x`, ORIGIN)).toBe(true);
    expect(isPreviewImageUrl("blob:https://obca.pl/x", ORIGIN)).toBe(false);
    expect(isPreviewImageUrl("https://cdn.example.com/logo.png", ORIGIN)).toBe(true);
    expect(isPreviewImageUrl("data:image/svg+xml,<svg/>", ORIGIN)).toBe(false);
  });
});

describe("pola pominięte", () => {
  it("brak pola — bez zmian na stronie (undefined), baner jak logo", () => {
    expect(parseBrandPreviewMessage({ type: BRAND_PREVIEW_UPDATE, bannerUrl: `blob:${ORIGIN}/b` }, ORIGIN)).toEqual({
      bannerUrl: `blob:${ORIGIN}/b`,
    });
    expect(parseBrandPreviewMessage({ type: BRAND_PREVIEW_UPDATE, bannerUrl: "javascript:x" }, ORIGIN)).toEqual({ bannerUrl: null });
  });
});
