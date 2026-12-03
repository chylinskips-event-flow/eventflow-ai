import { afterEach, describe, expect, it, vi } from "vitest";
import sharp from "sharp";
import { LOGO_BOX, fitLogoBox, isEventLogoUrl, loadEmailLogo, logoAttachments } from "@/lib/email/logo";
import { renderEmail } from "@/lib/email/layout";

const SUPA = "https://proj.supabase.co";
const url = (name: string) => `${SUPA}/storage/v1/object/public/event-logos/ev/${name}`;

function svg(fill: string, bg = "none") {
  return Buffer.from(
    `<svg xmlns="http://www.w3.org/2000/svg" width="400" height="100"><rect width="400" height="100" fill="${bg}"/><rect x="20" y="20" width="360" height="60" fill="${fill}"/></svg>`,
  );
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe("adres logo", () => {
  it("tylko bucket event-logos naszej instancji Supabase", () => {
    expect(isEventLogoUrl(url("logo.png"), SUPA)).toBe(true);
    expect(isEventLogoUrl("https://evil.example/storage/v1/object/public/event-logos/x.png", SUPA)).toBe(false);
    expect(isEventLogoUrl(`${SUPA}/storage/v1/object/public/avatars/x.png`, SUPA)).toBe(false);
    expect(isEventLogoUrl("nie-url", SUPA)).toBe(false);
    expect(isEventLogoUrl(url("logo.png"), undefined)).toBe(false);
  });
});

describe("wymiary logo", () => {
  it("poziome logo ograniczone szerokością, kwadratowe wysokością", () => {
    expect(fitLogoBox(800, 100)).toEqual({ width: LOGO_BOX.width, height: 23 });
    expect(fitLogoBox(400, 400)).toEqual({ width: LOGO_BOX.height, height: LOGO_BOX.height });
  });
});

describe("loadEmailLogo", () => {
  it("pobiera, zmniejsza do PNG i zwraca załącznik inline", async () => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", SUPA);
    const png = await sharp(svg("#111827")).png().toBuffer();
    const fetchMock = vi.fn(async () => new Response(new Uint8Array(png)));
    vi.stubGlobal("fetch", fetchMock);

    const loaded = await loadEmailLogo(url("ciemne.png"), "Expo & Co");
    expect(loaded).not.toBeNull();
    expect(loaded!.logo).toMatchObject({ src: "cid:event-logo", width: 176, height: 44, alt: "Expo & Co", light: false });
    const meta = await sharp(loaded!.attachment.content).metadata();
    expect(meta.format).toBe("png");
    expect(meta.width).toBeLessThanOrEqual(LOGO_BOX.width * 2);
    expect(logoAttachments(loaded)).toHaveLength(1);

    // Drugi mail tego samego wydarzenia nie pobiera pliku ponownie.
    await loadEmailLogo(url("ciemne.png"), "Expo & Co");
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("jasne logo na przezroczystym tle jest oznaczone jako jasne", async () => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", SUPA);
    const png = await sharp(svg("#ffffff")).png().toBuffer();
    vi.stubGlobal("fetch", async () => new Response(new Uint8Array(png)));
    const loaded = await loadEmailLogo(url("biale.png"), "Expo");
    expect(loaded!.logo.light).toBe(true);
  });

  it("błąd pobrania albo uszkodzony plik = mail bez logo", async () => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", SUPA);
    vi.spyOn(console, "warn").mockImplementation(() => {});
    vi.stubGlobal("fetch", async () => new Response("nie obraz"));
    expect(await loadEmailLogo(url("zly.png"), "Expo")).toBeNull();
    vi.stubGlobal("fetch", async () => new Response("", { status: 404 }));
    expect(await loadEmailLogo(url("brak.png"), "Expo")).toBeNull();
    expect(await loadEmailLogo(null, "Expo")).toBeNull();
    expect(logoAttachments(null)).toEqual([]);
  });
});

describe("logo w nagłówku", () => {
  it("białe tło pod ciemnym logo, alt escapowany", () => {
    const html = renderEmail({ title: "T", heading: null, contentHtml: "", logo: { src: "cid:event-logo", width: 120, height: 40, alt: "A <b>" } });
    expect(html).toContain('src="cid:event-logo"');
    expect(html).toContain('alt="A &lt;b&gt;"');
    expect(html).toContain('bgcolor="#ffffff"');
  });

  it("jasne logo na ciemnym pasku bez plakietki", () => {
    const html = renderEmail({ title: "T", heading: null, contentHtml: "", logo: { src: "cid:event-logo", height: 40, alt: "", light: true } });
    expect(html).not.toMatch(/<td bgcolor="#ffffff" style="padding: 8px 12px/);
  });
});
