import { describe, expect, it } from "vitest";
import { computeChecklist, computeEventPlan, missingBeforePublish, type ChecklistData } from "@/lib/event-checklist";
import {
  computeEventStages,
  currentStageKey,
  isPartnersVisible,
  isProgramVisible,
  type StageContext,
} from "@/lib/event-stages";
import type { SetupProfile } from "@/lib/setup-profile";

const data: ChecklistData = {
  eventId: "e1",
  status: "draft",
  startsAt: "2027-03-10T08:00:00Z",
  endsAt: "2027-03-10T16:00:00Z",
  location: null,
  logoUrl: null,
  primaryColor: null,
  registrationOpen: false,
  ticketTypes: 0,
  sessions: 0,
  speakers: 0,
  partners: 0,
  publicUrl: "https://eventro.pl/e/x",
  externalSiteUrl: "https://moja-konferencja.pl",
};

const profile: SetupProfile = {
  site: "own",
  entry: "free",
  program: true,
  partners: true,
  gamification: false,
  mixer: false,
  onsite: [],
};

const NOW = Date.parse("2026-12-14T12:00:00Z");
const ctx = (over: Partial<StageContext> = {}): StageContext => ({
  status: "draft",
  startsAt: data.startsAt,
  endsAt: data.endsAt,
  ownSite: true,
  now: NOW,
  program_hidden: true,
  partners_hidden: true,
  ...over,
});

describe("widoczność premiery", () => {
  it("brak kolumn (przed migracją) = widoczne", () => {
    expect(isProgramVisible({})).toBe(true);
    expect(isPartnersVisible({ partners_hidden: null })).toBe(true);
  });
  it("ukryte tylko przy true", () => {
    expect(isProgramVisible({ program_hidden: true })).toBe(false);
    expect(isPartnersVisible({ partners_hidden: false })).toBe(true);
  });
});

describe("etapy przygotowań", () => {
  const plan = computeEventPlan(data, profile);

  it("grupuje kroki planu w etapy po kolei", () => {
    const stages = computeEventStages(plan, ctx());
    expect(stages.map((s) => s.key)).toEqual(["start", "program", "partnerzy", "dzien", "po"]);
    expect(stages[0].steps.map((s) => s.key)).toEqual(["podstawy", "strona", "wyglad", "bilety", "publikacja"]);
    expect(stages[1].steps.map((s) => s.key)).toEqual(["program", "prelegenci"]);
    expect(stages[2].steps.map((s) => s.key)).toEqual(["partnerzy"]);
  });

  it("start zapisów: gotowe do publikacji bez programu i partnerów, zamknięty po publikacji", () => {
    const ready = computeEventPlan({ ...data, logoUrl: "https://x/l.png", registrationOpen: true }, profile);
    expect(computeEventStages(ready, ctx())[0].state).toBe("ready");
    expect(missingBeforePublish(ready)).toEqual([]);
    const published = computeEventPlan({ ...data, status: "published", logoUrl: "https://x/l.png", registrationOpen: true }, profile);
    const stages = computeEventStages(published, ctx({ status: "published" }));
    expect(stages[0].state).toBe("done");
    expect(currentStageKey(stages)).toBe("program");
  });

  it("program ukryty: stan wg kroków; widoczny: zamknięty", () => {
    expect(computeEventStages(plan, ctx())[1]).toMatchObject({ state: "todo", premiere: { kind: "program", hidden: true } });
    const half = computeEventPlan({ ...data, speakers: 3 }, profile);
    expect(computeEventStages(half, ctx())[1].state).toBe("in_progress");
    const full = computeEventPlan({ ...data, speakers: 3, sessions: 5 }, profile);
    expect(computeEventStages(full, ctx())[1].state).toBe("ready");
    expect(computeEventStages(full, ctx({ program_hidden: false }))[1]).toMatchObject({
      state: "done",
      stateLabel: "Widoczne dla uczestników",
    });
  });

  it("etap bez kroków znika, chyba że coś ukrywa", () => {
    const noPartners = computeEventPlan(data, { ...profile, partners: false });
    expect(computeEventStages(noPartners, ctx({ partners_hidden: false })).map((s) => s.key)).not.toContain("partnerzy");
    // Ukryte, a etapu nie ma w planie — zostaje, żeby organizator mógł pokazać partnerów.
    expect(computeEventStages(noPartners, ctx()).map((s) => s.key)).toContain("partnerzy");
  });

  it("efekty zależą od scenariusza", () => {
    const own = computeEventStages(plan, ctx());
    expect(own[0].attendeeEffect).toContain("z Twojej strony");
    const withExtras = computeEventStages(computeEventPlan(data, { ...profile, gamification: true, mixer: true }), ctx({ gamification: true, mixer: true }));
    expect(withExtras[2].attendeeEffect).toBe("Widzi partnerów i ich stoiska, zadania za punkty i ranking i zapisy do Business Mixera.");
    expect(withExtras[2].steps.map((s) => s.key)).toEqual(["partnerzy", "zadania", "nagrody", "mixer"]);
  });

  it("dzień i po wydarzeniu według dat", () => {
    const during = computeEventStages(plan, ctx({ now: Date.parse("2027-03-10T10:00:00Z") }));
    expect(during[3].stateLabel).toBe("Trwa");
    const after = computeEventStages(plan, ctx({ now: Date.parse("2027-03-11T10:00:00Z") }));
    expect(after[3].state).toBe("done");
    expect(after[4].state).toBe("done");
  });

  it("lista ogólna (bez kreatora) też ma etapy", () => {
    const basic = computeChecklist({ ...data, externalSiteUrl: null });
    const stages = computeEventStages(basic, ctx({ ownSite: false, program_hidden: false, partners_hidden: false }));
    expect(stages.map((s) => s.key)).toEqual(["start", "program", "partnerzy", "dzien", "po"]);
    expect(stages[0].attendeeEffect).toContain("na stronie wydarzenia");
  });
});
