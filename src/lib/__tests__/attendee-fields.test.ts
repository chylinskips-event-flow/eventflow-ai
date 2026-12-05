import { describe, expect, it } from "vitest";
import {
  collectedDataSummary,
  missingFieldMessage,
  missingRequiredFields,
  parseBadgeAvatar,
  nonEmptyProfile,
  parseRequiredFields,
  profileFromForm,
  profileFromStored,
  requiredFieldsFromForm,
} from "../attendee-fields";

describe("obowiązkowe dane uczestnika", () => {
  it("parsuje tylko znane pola, w stałej kolejności; brak kolumny = nic", () => {
    expect(parseRequiredFields(undefined)).toEqual([]);
    expect(parseRequiredFields(["goal", "company", "email", "company"])).toEqual(["company", "goal"]);
    const form = new FormData();
    form.append("required_field", "job_title");
    form.append("required_field", "hack");
    expect(requiredFieldsFromForm(form)).toEqual(["job_title"]);
  });

  it("brakujące pola: puste napisy, białe znaki i pusta lista zainteresowań", () => {
    const missing = missingRequiredFields(["company", "job_title", "interests"], {
      company: "  ",
      job_title: "CEO",
      interests: [],
    });
    expect(missing).toEqual(["company", "interests"]);
    expect(missingFieldMessage(missing)).toBe("Uzupełnij pole: Firma.");
    expect(missingFieldMessage(["interests"])).toBe("Wybierz co najmniej jedno zainteresowanie.");
    expect(missingFieldMessage([])).toBeNull();
  });

  it("opis danych dla partnerów", () => {
    expect(collectedDataSummary([])).toBe("imię, nazwisko, e-mail");
    expect(collectedDataSummary(["company", "job_title"])).toBe("imię, nazwisko, e-mail, firma, stanowisko");
  });
});

describe("zdjęcie na identyfikatorze", () => {
  it("nieznana wartość = zdjęcie albo inicjały (jak dotąd)", () => {
    expect(parseBadgeAvatar(undefined)).toBe("zdjecie_lub_inicjaly");
    expect(parseBadgeAvatar("brak")).toBe("brak");
    expect(parseBadgeAvatar("zdjecie")).toBe("zdjecie");
    expect(parseBadgeAvatar("x")).toBe("zdjecie_lub_inicjaly");
  });
});

describe("profil z kasy", () => {
  it("formularz: przycina, pomija puste; zapisany JSON: tylko znane pola", () => {
    const f = new FormData();
    f.set("company", "  ACME ");
    f.set("job_title", " ");
    f.append("interests", "AI");
    f.append("interests", "");
    expect(profileFromForm(f)).toEqual({ company: "ACME", job_title: null, industry: null, interests: ["AI"], goal: null });
    expect(profileFromStored(null)).toBeNull();
    expect(profileFromStored([])).toBeNull();
    expect(profileFromStored({ hack: 1 })).toBeNull();
    expect(nonEmptyProfile(profileFromStored({ company: "X", email: "a@b" }))).toEqual({ company: "X" });
  });
});

describe("cel udziału tylko z listy", () => {
  it("nieznana wartość = brak celu (wymagany cel wtedy niespełniony)", () => {
    const f = new FormData();
    f.set("goal", "<script>");
    expect(profileFromForm(f).goal).toBeNull();
    f.set("goal", "networking");
    expect(profileFromForm(f).goal).toBe("networking");
  });
});
