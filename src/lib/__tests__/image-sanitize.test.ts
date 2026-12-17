import { describe, expect, it } from "vitest";
import sharp from "sharp";
import { IMMUTABLE_CACHE_CONTROL, PUBLIC_IMAGE_SIZES, stripImageMetadata } from "@/lib/image-sanitize";

// Prawdziwy sharp: obrazy do publicznych bucketów zapisujemy bez EXIF/GPS/XMP.

const blob = (buf: Buffer, type: string) => new Blob([new Uint8Array(buf)], { type });

const withExif = (format: "jpeg" | "png" | "webp", opts: { orientation?: number } = {}) =>
  sharp({ create: { width: 40, height: 20, channels: 3, background: { r: 200, g: 20, b: 20 } } })
    .withExif({ IFD0: { Make: "TestCam", Copyright: "x" }, IFD3: { GPSLatitudeRef: "N", GPSLatitude: "52/1 13/1 0/1" } })
    .withMetadata(opts.orientation ? { orientation: opts.orientation } : {})
    [format]()
    .toBuffer();

describe("stripImageMetadata", () => {
  it.each([
    ["image/jpeg", "jpeg", "jpg"],
    ["image/png", "png", "png"],
    ["image/webp", "webp", "webp"],
  ] as const)("%s: usuwa EXIF (w tym GPS), zachowuje format", async (type, format, ext) => {
    const input = await withExif(format);
    expect((await sharp(input).metadata()).exif).toBeDefined();

    const out = await stripImageMetadata(blob(input, type));
    expect(out).not.toBeNull();
    expect(out!.contentType).toBe(type);
    expect(out!.ext).toBe(ext);
    const meta = await sharp(out!.body).metadata();
    expect(meta.format).toBe(format);
    expect(meta.exif).toBeUndefined();
    expect(meta.xmp).toBeUndefined();
    expect(out!.body.includes(Buffer.from("TestCam"))).toBe(false);
  });

  it("orientacja z EXIF jest wypalona w pikselach (zdjęcie z telefonu nie leży bokiem)", async () => {
    const out = await stripImageMetadata(blob(await withExif("jpeg", { orientation: 6 }), "image/jpeg"));
    const meta = await sharp(out!.body).metadata();
    expect([meta.width, meta.height]).toEqual([20, 40]);
    expect(meta.orientation).toBeUndefined();
  });

  it("niedozwolony typ albo uszkodzony plik → null", async () => {
    const svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"/>');
    expect(await stripImageMetadata(blob(svg, "image/svg+xml"))).toBeNull();
    expect(await stripImageMetadata(blob(Buffer.from("nie obraz"), "image/png"))).toBeNull();
  });
});

describe("stripImageMetadata — zmniejszanie (maxWidth)", () => {
  const big = (format: "jpeg" | "png" | "webp", width = 3000, height = 1500) =>
    sharp({ create: { width, height, channels: 3, background: { r: 10, g: 120, b: 200 } } })[format]().toBuffer();

  it.each([
    ["image/jpeg", "jpeg"],
    ["image/png", "png"],
    ["image/webp", "webp"],
  ] as const)("%s: szeroki obraz zmniejszony do maxWidth z zachowaniem proporcji i formatu", async (type, format) => {
    const out = await stripImageMetadata(blob(await big(format), type), type, { maxWidth: 1600, quality: 80 });
    const meta = await sharp(out!.body).metadata();
    expect(meta.format).toBe(format);
    expect([meta.width, meta.height]).toEqual([1600, 800]);
    expect(out!.contentType).toBe(type);
  });

  it("mniejszy obraz nie jest powiększany", async () => {
    const out = await stripImageMetadata(blob(await big("png", 300, 100), "image/png"), "image/png", PUBLIC_IMAGE_SIZES.logo);
    const meta = await sharp(out!.body).metadata();
    expect([meta.width, meta.height]).toEqual([300, 100]);
  });

  it("bez opcji rozmiar bez zmian (awatary uczestników)", async () => {
    const out = await stripImageMetadata(blob(await big("jpeg"), "image/jpeg"));
    const meta = await sharp(out!.body).metadata();
    expect([meta.width, meta.height]).toEqual([3000, 1500]);
  });

  it("orientacja z EXIF jest wypalana przed zmniejszeniem (maxWidth dotyczy obrazu po obrocie)", async () => {
    const input = await sharp({ create: { width: 2000, height: 1000, channels: 3, background: { r: 1, g: 2, b: 3 } } })
      .withMetadata({ orientation: 6 })
      .jpeg()
      .toBuffer();
    const out = await stripImageMetadata(blob(input, "image/jpeg"), "image/jpeg", { maxWidth: 500 });
    const meta = await sharp(out!.body).metadata();
    expect([meta.width, meta.height]).toEqual([500, 1000]);
  });

  it("presety rozmiarów i cache dla unikalnych ścieżek", () => {
    expect(PUBLIC_IMAGE_SIZES.content.maxWidth).toBe(1600);
    expect(PUBLIC_IMAGE_SIZES.logo.maxWidth).toBe(512);
    expect(IMMUTABLE_CACHE_CONTROL).toBe("31536000");
  });
});
