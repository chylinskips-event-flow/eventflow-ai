import { describe, expect, it } from "vitest";
import { resolveTabKey, tabFromHash, urlForTab } from "@/lib/url-tabs";
import {
  ATTENDEE_TAB_KEYS,
  ATTENDEE_TAB_STATUS,
  SETTINGS_DEFAULT_TAB,
  SETTINGS_TAB_KEYS,
  attendeeTabs,
  partnerDetailTabs,
  type PartnerDetailState,
} from "@/lib/organizer-tabs";

describe("?tab= w adresie", () => {
  it("widoczna zakładka → ta zakładka", () => {
    expect(resolveTabKey("branding", SETTINGS_TAB_KEYS, SETTINGS_DEFAULT_TAB)).toBe("branding");
    expect(resolveTabKey(["identyfikatory", "x"], SETTINGS_TAB_KEYS, SETTINGS_DEFAULT_TAB)).toBe("identyfikatory");
  });
  it("nieznana, pusta albo ukryta wartość → domyślna", () => {
    expect(resolveTabKey("cokolwiek", SETTINGS_TAB_KEYS, SETTINGS_DEFAULT_TAB)).toBe("ogolne");
    expect(resolveTabKey(undefined, SETTINGS_TAB_KEYS, SETTINGS_DEFAULT_TAB)).toBe("ogolne");
    expect(resolveTabKey("leady", ["wizytowka", "stoisko"], "wizytowka")).toBe("wizytowka");
  });
  it("adres po zmianie zakładki: domyślna bez parametru, stara kotwica usunięta", () => {
    expect(urlForTab("https://x.pl/admin/events/1?tab=branding#branding", "ogolne", "ogolne")).toBe("https://x.pl/admin/events/1");
    expect(urlForTab("https://x.pl/admin/events/1", "branding", "ogolne")).toBe("https://x.pl/admin/events/1?tab=branding");
  });
});

describe("stare linki z kotwicą", () => {
  it("#branding (dawna sekcja ustawień) → zakładka", () => {
    expect(tabFromHash("#branding", SETTINGS_TAB_KEYS)).toBe("branding");
    expect(tabFromHash("#strefa-niebezpieczna", SETTINGS_TAB_KEYS)).toBe("strefa-niebezpieczna");
  });
  it("#stoisko z maila do organizatora → zakładka „Stoisko”", () => {
    expect(tabFromHash("#stoisko", ["wizytowka", "stoisko"])).toBe("stoisko");
  });
  it("nieznana kotwica albo ukryta zakładka → brak zmiany", () => {
    expect(tabFromHash("#nic", SETTINGS_TAB_KEYS)).toBeNull();
    expect(tabFromHash("", SETTINGS_TAB_KEYS)).toBeNull();
    expect(tabFromHash("#leady", ["wizytowka", "stoisko"])).toBeNull();
  });
  it("aliasy kotwic", () => {
    expect(tabFromHash("#zapotrzebowanie", ["wizytowka", "stoisko"], { zapotrzebowanie: "stoisko" })).toBe("stoisko");
  });
});

describe("szczegóły partnera — zakładki", () => {
  const base: PartnerDetailState = { draftPending: false, pendingMaterials: 0, pendingBoothItems: 0, leads: null };
  const keys = (s: PartnerDetailState) => partnerDetailTabs(s).tabs.map((t) => t.key);

  it("bez Fazy B (flaga/bramka wyłączona) nie ma zakładki „Leady”", () => {
    expect(keys(base)).toEqual(["wizytowka", "materialy", "stoisko", "kontakt", "dostep"]);
  });
  it("„Leady” tylko przy włączonej funkcji", () => {
    expect(keys({ ...base, leads: { pendingQuestions: 0 } })).toEqual(["wizytowka", "materialy", "stoisko", "leady", "kontakt", "dostep"]);
  });
  it("znacznik ● przy zakładkach z czymś do akceptacji", () => {
    const { tabs } = partnerDetailTabs({ ...base, pendingMaterials: 2, pendingBoothItems: 3 });
    expect(tabs.find((t) => t.key === "materialy")?.mark?.label).toBe("do akceptacji: 2");
    expect(tabs.find((t) => t.key === "stoisko")?.mark?.label).toBe("do akceptacji: 3");
    expect(tabs.find((t) => t.key === "wizytowka")?.mark).toBeNull();
  });
  it("domyślna = pierwsza zakładka z czymś do akceptacji, inaczej Wizytówka", () => {
    expect(partnerDetailTabs(base).defaultTab).toBe("wizytowka");
    expect(partnerDetailTabs({ ...base, pendingBoothItems: 1 }).defaultTab).toBe("stoisko");
    expect(partnerDetailTabs({ ...base, draftPending: true, pendingBoothItems: 1 }).defaultTab).toBe("wizytowka");
    expect(partnerDetailTabs({ ...base, leads: { pendingQuestions: 1 } }).defaultTab).toBe("leady");
  });
  it("błąd wczytania logistyki: zakładka „Stoisko” jest, bez znacznika", () => {
    const { tabs } = partnerDetailTabs({ ...base, pendingBoothItems: null });
    expect(tabs.find((t) => t.key === "stoisko")?.mark).toBeNull();
  });
});

describe("uczestnicy — zakładki statusu", () => {
  it("liczniki w etykietach, ● przy oczekujących", () => {
    const { tabs } = attendeeTabs({ pending: 2, approved: 5, rejected: 1 });
    expect(tabs.map((t) => t.label)).toEqual(["Wszyscy (8)", "Oczekujący (2)", "Zatwierdzeni (5)", "Odrzuceni (1)"]);
    expect(tabs.find((t) => t.key === "oczekujacy")?.mark?.label).toBe("do akceptacji: 2");
  });
  it("domyślna jak dotąd: „Oczekujący”, gdy ktoś czeka, inaczej „Wszyscy”", () => {
    expect(attendeeTabs({ pending: 1, approved: 0, rejected: 0 }).defaultTab).toBe("oczekujacy");
    expect(attendeeTabs({ pending: 0, approved: 3, rejected: 0 }).defaultTab).toBe("wszyscy");
  });
  it("?tab= → filtr statusu; nieznana wartość → domyślna", () => {
    expect(ATTENDEE_TAB_STATUS[resolveTabKey("zatwierdzeni", ATTENDEE_TAB_KEYS, "wszyscy")]).toBe("approved");
    expect(resolveTabKey("pending", ATTENDEE_TAB_KEYS, "wszyscy")).toBe("wszyscy");
    expect(ATTENDEE_TAB_STATUS.wszyscy).toBeNull();
  });
});

describe("szczegóły partnera — „Bilety partnera”", () => {
  const base: PartnerDetailState = { draftPending: false, pendingMaterials: 0, pendingBoothItems: 0, leads: null };
  const keys = (s: PartnerDetailState) => partnerDetailTabs(s).tabs.map((t) => t.key);
  it("zakładka tylko przy bazie z migracją, przed „Kontakt”, bez znacznika", () => {
    expect(keys({ ...base, partnerAttendees: false })).not.toContain("bilety");
    expect(keys({ ...base, partnerAttendees: true })).toEqual(["wizytowka", "materialy", "stoisko", "bilety", "kontakt", "dostep"]);
    const { tabs, defaultTab } = partnerDetailTabs({ ...base, partnerAttendees: true });
    expect(tabs.find((t) => t.key === "bilety")?.mark).toBeUndefined();
    expect(defaultTab).toBe("wizytowka");
  });
});
