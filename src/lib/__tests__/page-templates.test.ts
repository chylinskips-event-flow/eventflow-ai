import { describe, expect, it } from "vitest";
import { validateSectionContent } from "../event-sections";
import { validatePageStyle } from "../event-page-style";
import { validateSectionStyle } from "../event-section-style";
import { parseRegisterIntro } from "../register-intro";
import { PAGE_TEMPLATES, TEMPLATE_EXAMPLE_KEY, registrationSteps, templateSectionStyle, type TemplateEvent } from "../page-templates";

const base: TemplateEvent = {
  name: "Konferencja HR",
  starts_at: "2027-03-05T08:00:00Z",
  ends_at: "2027-03-05T16:00:00Z",
  timezone: "Europe/Warsaw",
  location: "Targowa 1, Łódź",
  event_type: null,
  requires_approval: false,
  usesTickets: false,
};
const variants: [string, TemplateEvent][] = [
  ["zapis", base],
  ["zatwierdzanie", { ...base, requires_approval: true }],
  ["bilety", { ...base, usesTickets: true }],
  ["bez miejsca i daty", { ...base, location: null, starts_at: null, ends_at: null }],
];

describe("szablony stron wydarzenia", () => {
  for (const template of PAGE_TEMPLATES) {
    for (const [label, event] of variants) {
      it(`${template.name} (${label}): treść, styl i kroki rejestracji przechodzą walidację`, () => {
        expect(validatePageStyle(template.style)).toBeNull();
        const items = template.build(event);
        expect(items.filter((i) => i.kind === "builtin" && i.type === "blok_rejestracja")).toHaveLength(1);
        for (const item of items) {
          if (item.style) expect(validateSectionStyle(templateSectionStyle(item.style))).toBeNull();
          if (item.kind === "section") {
            expect(validateSectionContent(item.type, item.content)).toBeNull();
            // Przykładowa treść zawsze ukryta i oznaczona; treść z danych — widoczna.
            expect(item.content[TEMPLATE_EXAMPLE_KEY] === true).toBe(!item.enabled);
          } else if (item.intro) {
            expect(parseRegisterIntro(item.intro)).not.toBeNull();
          }
        }
        // Dojazd tylko, gdy znamy adres.
        expect(items.some((i) => i.kind === "section" && i.type === "dojazd")).toBe(
          template.key === "konferencja" && !!event.location,
        );
      });
    }
  }

  it("kroki rejestracji zgodne z trybem wydarzenia", () => {
    expect(registrationSteps(base)).toMatch(/od razu mailem/);
    expect(registrationSteps({ ...base, requires_approval: true })).toMatch(/potwierdzi/);
    expect(registrationSteps({ ...base, usesTickets: true })).toMatch(/Wybierz bilet/);
  });
});
