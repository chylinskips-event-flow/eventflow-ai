import { describe, it, expect } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { BadgePreview } from "../badges/badge-preview";

// Podgląd identyfikatora odwzorowuje reguły PDF (badge-pdf.tsx).
describe("BadgePreview", () => {
  const base = { eventName: "Targi 2026", logoUrl: null, primaryColor: "#fde047", badgeBgUrl: null };

  it("bez tła: nagłówek w kolorze akcentu z nazwą, na jasnym akcencie ciemny tekst", () => {
    const html = renderToStaticMarkup(<BadgePreview {...base} />);
    expect(html).toContain("Targi 2026");
    expect(html).toContain("background-color:#fde047");
    expect(html).toContain("color:#111111");
  });

  it("z tłem i bez logo: bez nagłówka i bez nazwy wydarzenia", () => {
    const html = renderToStaticMarkup(<BadgePreview {...base} badgeBgUrl="https://x/bg.webp" />);
    expect(html).toContain('src="https://x/bg.webp"');
    expect(html).not.toContain("Targi 2026");
  });

  it("z tłem i logo: logo na ciemnym pasku, nadal bez nazwy", () => {
    const html = renderToStaticMarkup(
      <BadgePreview {...base} badgeBgUrl="https://x/bg.webp" logoUrl="https://x/logo.png" />,
    );
    expect(html).toContain('src="https://x/logo.png"');
    expect(html).toContain("rgba(0,0,0,0.55)");
    expect(html).not.toContain("Targi 2026");
  });
});
