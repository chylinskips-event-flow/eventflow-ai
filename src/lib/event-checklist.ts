// Checklista startowa wydarzenia (panel organizatora) — czysta logika, client-safe, testowalna.
// Dane liczy serwer przy renderze strony wydarzenia (lekkie count/exists).

import { hasCustomEventColor } from "./event-theme";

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
};

export type ChecklistStepKey = "podstawy" | "wyglad" | "bilety" | "program" | "partnerzy" | "publikacja";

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

  const required = steps.filter((s) => !s.optional);
  const done = required.filter((s) => s.done).length;
  return { steps, done, total: required.length, complete: done === required.length };
}

/** Wymagane kroki (bez samej publikacji), których brakuje — ostrzeżenie w oknie „Opublikować event?”. */
export function missingBeforePublish(c: Checklist): { title: string; href: string }[] {
  return c.steps
    .filter((s) => !s.optional && !s.done && s.key !== "publikacja")
    .map((s) => ({ title: s.title, href: s.href }));
}

/** Domyślnie rozwinięta, dopóki ukończono mniej niż 3 kroki. */
export function checklistStartsExpanded(c: Checklist): boolean {
  return c.done < COLLAPSE_AFTER_DONE;
}

export const checklistHiddenKey = (eventId: string) => `eventro:checklist-hidden:${eventId}`;
