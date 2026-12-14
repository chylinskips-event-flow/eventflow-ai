// Checklista startowa wydarzenia (panel organizatora) — czysta logika, client-safe, testowalna.
// Dane liczy serwer przy renderze strony wydarzenia (lekkie count/exists).

import { hasCustomEventColor } from "./event-theme";
import type { SetupProfile } from "./setup-profile";

export type ChecklistData = {
  eventId: string;
  status: string;
  startsAt: string | null;
  endsAt: string | null;
  location: string | null;
  logoUrl: string | null;
  primaryColor: string | null;
  registrationOpen: boolean;
  ticketTypes: number;
  sessions: number;
  speakers: number;
  partners: number;
  /** Publiczny adres strony (buildEventApexUrl) — pokazywany przy kroku „Opublikuj”. */
  publicUrl: string;
  /** Własna strona wydarzenia organizatora (poza Eventro) albo null/brak. */
  externalSiteUrl?: string | null;
  /** Odpowiedzi z kreatora scenariuszy — gdy są, kroki wynikają ze scenariusza (computeEventPlan). */
  profile?: SetupProfile | null;
  requiresApproval?: boolean;
  quests?: number;
  rewards?: number;
  mixers?: number;
  meals?: number;
  accessLevels?: number;
};

export type ChecklistStepKey =
  | "podstawy"
  | "strona"
  | "wyglad"
  | "bilety"
  | "program"
  | "prelegenci"
  | "partnerzy"
  | "zadania"
  | "nagrody"
  | "mixer"
  | "posilki"
  | "strefy"
  | "publikacja";

export type ChecklistStep = {
  key: ChecklistStepKey;
  title: string;
  description: string;
  done: boolean;
  /** Krok opcjonalny nie blokuje 100%. */
  optional: boolean;
  href: string;
  /** Dodatkowy link (np. publiczna strona po publikacji). */
  extraLink?: { href: string; label: string };
};

export type Checklist = {
  steps: ChecklistStep[];
  /** Ukończone kroki wymagane / wszystkie wymagane (opcjonalne liczone osobno). */
  done: number;
  total: number;
  complete: boolean;
};

/**
 * Ile ukończonych kroków, by checklista była domyślnie zwinięta. Nowe wydarzenie ma od razu
 * 2 kroki (Podstawy z formularza, otwarta rejestracja) — przy progu 3 nowy organizator widzi ją
 * rozwiniętą.
 */
export const COLLAPSE_AFTER_DONE = 3;

export function computeChecklist(d: ChecklistData): Checklist {
  if (d.profile) return computeEventPlan(d, d.profile);
  const base = `/admin/events/${d.eventId}`;
  const customColor = hasCustomEventColor(d.primaryColor);
  const published = d.status !== "draft";
  // Własna strona wydarzenia: strona w Eventro jest aplikacją uczestnika, więc jej wygląd i program
  // nie blokują przygotowań (program włącza Moją agendę, Q&A i panel prowadzącego).
  const ownSite = Boolean(d.externalSiteUrl);

  const steps: ChecklistStep[] = [
    {
      key: "podstawy",
      title: "Podstawy",
      description: "Data i godzina początku i końca. Dodaj też miejsce, jeśli je znasz.",
      // Tylko to, czego wymaga formularz „Nowy event” — lokalizacja jest opcjonalna.
      done: !!d.startsAt && !!d.endsAt,
      optional: false,
      href: `${base}/settings?tab=ogolne`,
    },
    {
      key: "wyglad",
      title: ownSite ? "Logo i kolor" : "Wygląd strony",
      description: ownSite
        ? "Logo lub kolor akcentu w mailach, na biletach, identyfikatorach i w formularzu na Twojej stronie."
        : "Logo lub własny kolor akcentu na stronie wydarzenia.",
      done: !!d.logoUrl || customColor,
      optional: false,
      href: `${base}/settings?tab=branding`,
    },
    {
      key: "bilety",
      title: "Bilety / rejestracja",
      description:
        d.ticketTypes > 0
          ? "Typy biletów są gotowe."
          : d.registrationOpen
            ? "Rejestracja jest otwarta i uczestnicy zapiszą się bezpłatnie. Dodaj bilety, jeśli chcesz je sprzedawać."
            : "Dodaj typ biletu albo otwórz rejestrację.",
      done: d.ticketTypes > 0 || d.registrationOpen,
      optional: false,
      href: `${base}/tickets`,
    },
    {
      key: "program",
      title: "Program",
      description: ownSite
        ? "Opcjonalnie: agenda w Eventro włącza Moją agendę, „Teraz trwa”, Q&A i panel prowadzącego."
        : "Co najmniej jedna pozycja agendy albo prelegent.",
      done: d.sessions > 0 || d.speakers > 0,
      optional: ownSite,
      href: `${base}/sessions`,
    },
    {
      key: "partnerzy",
      title: "Partnerzy",
      description: "Sponsorzy i wystawcy z wizytówką i stoiskiem.",
      done: d.partners > 0,
      optional: true,
      href: `${base}/partners`,
    },
    {
      key: "publikacja",
      title: "Opublikuj",
      description: ownSite
        ? published
          ? "Formularz na Twojej stronie i panel uczestnika działają."
          : "Opublikuj wydarzenie, żeby zadziałał formularz na Twojej stronie i panel uczestnika."
        : published
          ? "Strona wydarzenia jest publiczna."
          : "Opublikuj wydarzenie, żeby uczestnicy mogli wejść na stronę i się zapisać.",
      done: published,
      optional: false,
      href: `${base}/settings?tab=ogolne`,
      extraLink: published
        ? ownSite
          ? { href: d.externalSiteUrl!, label: "Twoja strona" }
          : { href: d.publicUrl, label: "Zobacz stronę" }
        : undefined,
    },
  ];

  return summarize(steps);
}

function summarize(steps: ChecklistStep[]): Checklist {
  const required = steps.filter((s) => !s.optional);
  const done = required.filter((s) => s.done).length;
  return { steps, done, total: required.length, complete: done === required.length };
}

/**
 * Plan przygotowań według scenariusza z kreatora: tylko kroki, których organizator potrzebuje
 * (własna strona albo strona w Eventro, rejestracja albo bilety, agenda, partnerzy, grywalizacja,
 * Business Mixer, posiłki, strefy). Wybrane w kreatorze kroki są wymagane; ✓ liczone z danych.
 */
export function computeEventPlan(d: ChecklistData, p: SetupProfile): Checklist {
  const base = `/admin/events/${d.eventId}`;
  const published = d.status !== "draft";
  const ownSite = p.site === "own";
  const steps: ChecklistStep[] = [];
  const add = (step: Omit<ChecklistStep, "optional"> & { optional?: boolean }) =>
    steps.push({ optional: false, ...step });

  add({
    key: "podstawy",
    title: "Podstawy",
    description: "Data i godzina początku i końca. Dodaj też miejsce, jeśli je znasz.",
    done: !!d.startsAt && !!d.endsAt,
    href: `${base}/settings?tab=ogolne`,
  });
  if (ownSite) {
    add({
      key: "strona",
      title: "Twoja strona",
      description: d.externalSiteUrl
        ? "Wklej na swojej stronie kod formularza rejestracji, a jeśli chcesz, także agendy i prelegentów."
        : "Podaj adres swojej strony i wklej na niej kod formularza rejestracji.",
      done: !!d.externalSiteUrl,
      href: `${base}/settings?tab=formularz`,
    });
  }
  add({
    key: "wyglad",
    title: ownSite ? "Logo i kolor" : "Wygląd strony",
    description: ownSite
      ? "Logo lub kolor akcentu w mailach, na biletach, identyfikatorach i w formularzu na Twojej stronie."
      : "Logo lub własny kolor akcentu na stronie wydarzenia.",
    done: !!d.logoUrl || hasCustomEventColor(d.primaryColor),
    href: `${base}/settings?tab=branding`,
  });
  if (p.entry === "tickets") {
    add({
      key: "bilety",
      title: "Bilety",
      description: d.ticketTypes > 0 ? "Typy biletów są gotowe." : "Dodaj typy biletów: płatne lub bezpłatne, z limitem miejsc.",
      done: d.ticketTypes > 0,
      href: `${base}/tickets`,
    });
  } else {
    const approval = p.entry === "approval";
    add({
      key: "bilety",
      title: approval ? "Rejestracja z akceptacją" : "Rejestracja",
      description: approval
        ? "Otwórz rejestrację z akceptacją zgłoszeń. Zgłoszenia zatwierdzisz w zakładce Uczestnicy."
        : "Otwórz rejestrację, a uczestnicy zapiszą się bezpłatnie.",
      done: d.registrationOpen && (!approval || d.requiresApproval === true),
      href: `${base}/settings?tab=ogolne`,
    });
  }
  if (p.program) {
    add({
      key: "program",
      title: "Agenda",
      description: "Sesje z godzinami i salami. Uczestnicy ułożą z nich Moją agendę, a w dniu wydarzenia zobaczą „Teraz trwa” i zadadzą pytania.",
      done: d.sessions > 0,
      href: `${base}/sessions`,
    });
    add({
      key: "prelegenci",
      title: "Prelegenci",
      description: "Zdjęcia, firmy i opisy prelegentów. Przypiszesz ich do sesji w agendzie.",
      done: d.speakers > 0,
      href: `${base}/speakers`,
    });
  }
  if (p.partners) {
    add({
      key: "partnerzy",
      title: "Partnerzy",
      description: "Sponsorzy i wystawcy z wizytówką i stoiskiem.",
      done: d.partners > 0,
      href: `${base}/partners`,
    });
  }
  if (p.gamification) {
    add({
      key: "zadania",
      title: "Zadania grywalizacji",
      description: "Zadania za punkty: odwiedziny stoisk, sesje, quizy. Uczestnicy zobaczą ranking.",
      done: (d.quests ?? 0) > 0,
      href: `${base}/quests`,
    });
    add({
      key: "nagrody",
      title: "Nagrody",
      description: "Nagrody do odebrania za punkty.",
      done: (d.rewards ?? 0) > 0,
      optional: true,
      href: `${base}/rewards`,
    });
  }
  if (p.mixer) {
    add({
      key: "mixer",
      title: "Business Mixer",
      description: "Rundy rozmów w parach lub grupach dopasowanych według zainteresowań.",
      done: (d.mixers ?? 0) > 0,
      href: `${base}/mixer`,
    });
  }
  if (p.onsite.includes("meals")) {
    add({
      key: "posilki",
      title: "Posiłki",
      description: "Posiłki wydawane na kod QR uczestnika, bez podwójnego odbioru.",
      done: (d.meals ?? 0) > 0,
      href: `${base}/meals`,
    });
  }
  if (p.onsite.includes("zones")) {
    add({
      key: "strefy",
      title: "Strefy wejścia",
      description: "Strefy (np. VIP, warsztaty) i kto ma do nich wstęp.",
      done: (d.accessLevels ?? 0) > 0,
      href: `${base}/access`,
    });
  }
  add({
    key: "publikacja",
    title: "Opublikuj",
    description: ownSite
      ? published
        ? "Formularz na Twojej stronie i panel uczestnika działają."
        : "Opublikuj wydarzenie, żeby zadziałał formularz na Twojej stronie i panel uczestnika."
      : published
        ? "Strona wydarzenia jest publiczna."
        : "Opublikuj wydarzenie, żeby uczestnicy mogli wejść na stronę i się zapisać.",
    done: published,
    href: `${base}/settings?tab=ogolne`,
    extraLink: published
      ? ownSite && d.externalSiteUrl
        ? { href: d.externalSiteUrl, label: "Twoja strona" }
        : { href: d.publicUrl, label: "Zobacz stronę" }
      : undefined,
  });
  return summarize(steps);
}

/** Kroki etapu „Start zapisów” (event-stages.ts) — tylko one są potrzebne do publikacji. */
const REGISTRATION_START_STEPS: ReadonlySet<ChecklistStepKey> = new Set(["podstawy", "strona", "wyglad", "bilety"]);

/**
 * Wymagane kroki etapu „Start zapisów”, których brakuje — ostrzeżenie w oknie „Opublikować event?”.
 * Program, partnerzy i atrakcje dochodzą w kolejnych etapach, więc nie blokują otwarcia zapisów.
 */
export function missingBeforePublish(c: Checklist): { title: string; href: string }[] {
  return c.steps
    .filter((s) => REGISTRATION_START_STEPS.has(s.key) && !s.optional && !s.done)
    .map((s) => ({ title: s.title, href: s.href }));
}

/** Domyślnie rozwinięta, dopóki ukończono mniej niż 3 kroki. */
export function checklistStartsExpanded(c: Checklist): boolean {
  return c.done < COLLAPSE_AFTER_DONE;
}

export const checklistHiddenKey = (eventId: string) => `eventro:checklist-hidden:${eventId}`;
