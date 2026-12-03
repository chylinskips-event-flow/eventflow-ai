import { describe, it, expect } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { BrandPagePreview } from "../brand-preview";
import { getEventColorVars } from "@/lib/event-theme";

describe("BrandPagePreview", () => {
  const props = { eventName: "Targi Łódź", logoUrl: null, when: "10 gru 2026", location: "EC1" };

  it("przycisk w kolorze akcentu z tymi samymi tokenami co strona", () => {
    const vars = getEventColorVars("#0f766e");
    const html = renderToStaticMarkup(<BrandPagePreview {...props} color="#0f766e" />);
    expect(html).toContain(`background-color:${vars["--primary"]};color:${vars["--primary-foreground"]}`);
    expect(html).toContain("Zarejestruj się");
    expect(html).toContain("TŁ"); // inicjały, gdy brak logo
  });

  it("jasny akcent: ciemny tekst na przycisku; logo zamiast inicjałów", () => {
    const html = renderToStaticMarkup(<BrandPagePreview {...props} color="#ffeb3b" logoUrl="https://x/logo.png" />);
    expect(getEventColorVars("#ffeb3b")["--primary-foreground"]).not.toBe("#ffffff");
    expect(html).toContain('src="https://x/logo.png"');
    expect(html).not.toContain(">TŁ<");
  });
});
