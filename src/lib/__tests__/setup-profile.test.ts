import { describe, expect, it } from "vitest";
import { computeChecklist, computeEventPlan, missingBeforePublish, type ChecklistData } from "../event-checklist";
import { describeSetupProfile, parseSetupProfile, suggestSetupProfile, type SetupProfile } from "../setup-profile";

const base: ChecklistData = {
  eventId: "ev1",
  status: "draft",
  startsAt: "2027-01-10T09:00:00Z",
  endsAt: "2027-01-10T17:00:00Z",
  location: null,
  logoUrl: null,
  primaryColor: null,
  registrationOpen: true,
  ticketTypes: 0,
  sessions: 0,
  speakers: 0,
  partners: 0,
  publicUrl: "https://eventro.pl/e/ev1",
};

const profile: SetupProfile = {
  site: "eventro",
  entry: "free",
  program: false,
  partners: false,
  gamification: false,
  mixer: false,
  onsite: [],
};

const keys = (p: SetupProfile, d: Partial<ChecklistData> = {}) => computeEventPlan({ ...base, ...d }, p).steps.map((s) => s.key);

describe("parseSetupProfile", () => {
  it("pusty lub niepełny profil — null (lista ogólna)", () => {
    expect(parseSetupProfile({})).toBeNull();
    expect(parseSetupProfile(null)).toBeNull();
    expect(parseSetupProfile([])).toBeNull();
    expect(parseSetupProfile({ site: "own" })).toBeNull();
    expect(parseSetupProfile({ site: "inna", entry: "free" })).toBeNull();
  });

  it("odczytuje odpowiedzi i odrzuca nieznane opcje na miejscu", () => {
    expect(
      parseSetupProfile({ site: "own", entry: "tickets", program: true, mixer: "tak", onsite: ["meals", "parking"] }),
    ).toEqual({ site: "own", entry: "tickets", program: true, partners: false, gamification: false, mixer: false, onsite: ["meals"] });
  });
});

describe("suggestSetupProfile", () => {
  it("podpowiada odpowiedzi z danych wydarzenia", () => {
    expect(
      suggestSetupProfile({
        externalSiteUrl: "https://firma.pl",
        requiresApproval: true,
        ticketTypes: 0,
        partners: 2,
        quests: 1,
        mixers: 0,
        meals: 3,
        accessLevels: 0,
      }),
    ).toEqual({ site: "own", entry: "approval", program: true, partners: true, gamification: true, mixer: false, onsite: ["meals"] });
    expect(
      suggestSetupProfile({ externalSiteUrl: null, requiresApproval: true, ticketTypes: 1, partners: 0, quests: 0, mixers: 0, meals: 0, accessLevels: 0 })
        .entry,
    ).toBe("tickets");
  });
});

describe("computeEventPlan", () => {
  it("minimalny scenariusz: podstawy, wygląd, rejestracja, publikacja", () => {
    expect(keys(profile)).toEqual(["podstawy", "wyglad", "bilety", "publikacja"]);
  });

  it("pełny scenariusz: kroki w kolejności, nagrody opcjonalne", () => {
    const full: SetupProfile = { site: "own", entry: "tickets", program: true, partners: true, gamification: true, mixer: true, onsite: ["meals", "zones"] };
    const plan = computeEventPlan(base, full);
    expect(plan.steps.map((s) => s.key)).toEqual([
      "podstawy",
      "strona",
      "wyglad",
      "bilety",
      "program",
      "prelegenci",
      "partnerzy",
      "zadania",
      "nagrody",
      "mixer",
      "posilki",
      "strefy",
      "publikacja",
    ]);
    expect(plan.steps.filter((s) => s.optional).map((s) => s.key)).toEqual(["nagrody"]);
    expect(plan.total).toBe(12);
  });

  it("✓ liczone z danych", () => {
    const full: SetupProfile = { site: "own", entry: "tickets", program: true, partners: false, gamification: true, mixer: true, onsite: ["meals", "zones"] };
    const plan = computeEventPlan(
      { ...base, externalSiteUrl: "https://firma.pl", ticketTypes: 1, sessions: 2, speakers: 0, quests: 1, mixers: 1, meals: 1, accessLevels: 0 },
      full,
    );
    const done = Object.fromEntries(plan.steps.map((s) => [s.key, s.done]));
    expect(done).toMatchObject({ strona: true, bilety: true, program: true, prelegenci: false, zadania: true, mixer: true, posilki: true, strefy: false });
  });

  it("rejestracja z akceptacją wymaga włączonej akceptacji", () => {
    const p = { ...profile, entry: "approval" as const };
    expect(computeEventPlan({ ...base, requiresApproval: false }, p).steps.find((s) => s.key === "bilety")?.done).toBe(false);
    expect(computeEventPlan({ ...base, requiresApproval: true }, p).steps.find((s) => s.key === "bilety")?.done).toBe(true);
    expect(computeEventPlan({ ...base, requiresApproval: true }, p).steps.find((s) => s.key === "bilety")?.title).toBe(
      "Rejestracja z akceptacją",
    );
  });

  it("bilety: bez typów biletów krok niezrobiony, mimo otwartej rejestracji", () => {
    expect(computeEventPlan(base, { ...profile, entry: "tickets" }).steps.find((s) => s.key === "bilety")?.done).toBe(false);
  });

  it("computeChecklist z profilem zwraca plan; ostrzeżenie przed publikacją według planu", () => {
    const p: SetupProfile = { ...profile, gamification: true };
    const c = computeChecklist({ ...base, profile: p });
    expect(c.steps.map((s) => s.key)).toContain("zadania");
    expect(missingBeforePublish(c).map((m) => m.title)).toEqual(["Wygląd strony", "Zadania grywalizacji"]);
    // Bez profilu — lista ogólna.
    expect(computeChecklist(base).steps.map((s) => s.key)).toEqual(["podstawy", "wyglad", "bilety", "program", "partnerzy", "publikacja"]);
  });

  it("opublikowane z własną stroną: link do Twojej strony", () => {
    const plan = computeEventPlan({ ...base, status: "published", externalSiteUrl: "https://firma.pl" }, { ...profile, site: "own" });
    expect(plan.steps.at(-1)?.extraLink).toEqual({ href: "https://firma.pl", label: "Twoja strona" });
  });
});

describe("describeSetupProfile", () => {
  it("krótki opis scenariusza", () => {
    expect(describeSetupProfile({ site: "own", entry: "tickets", program: true, partners: false, gamification: true, mixer: false, onsite: ["meals"] })).toBe(
      "własna strona · bilety · agenda · grywalizacja · posiłki",
    );
  });
});
