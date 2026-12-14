// Etapy przygotowań wydarzenia (panel organizatora) i „premiera” etapu — czysta logika, client-safe.
// Kroki planu (event-checklist.ts) są grupowane w etapy realizacji konferencji. Każdy etap mówi,
// co trzeba uzupełnić i co z tego wynika dla uczestnika oraz dla strony organizatora. Etapy
// „Program” i „Partnerzy i atrakcje” mogą być ukryte przed uczestnikami do zamknięcia (premiera).

import type { Checklist, ChecklistStep, ChecklistStepKey } from "./event-checklist";

export type StageKey = "start" | "program" | "partnerzy" | "dzien" | "po";
/** Treść, którą da się ukryć do premiery etapu. */
export type PremiereKind = "program" | "partners";

/** Kolumny wydarzenia z premierą; brak kolumny przed migracją = undefined = widoczne. */
export type PremiereFields = {
  program_hidden?: boolean | null;
  program_released_at?: string | null;
  partners_hidden?: boolean | null;
  partners_released_at?: string | null;
};

/** Agenda, sesje i prelegenci widoczni dla uczestników i publiczności. */
export function isProgramVisible(event: PremiereFields): boolean {
  return event.program_hidden !== true;
}

/** Partnerzy (lista, wizytówki, materiały) widoczni dla uczestników i publiczności. */
export function isPartnersVisible(event: PremiereFields): boolean {
  return event.partners_hidden !== true;
}

/** Komunikat dla uczestnika, gdy program czeka na premierę. */
export const PROGRAM_SOON_TEXT = "Program pojawi się wkrótce. Organizator kończy przygotowania, zajrzyj tu ponownie.";
/** Komunikat dla uczestnika, gdy partnerzy czekają na premierę. */
export const PARTNERS_SOON_TEXT = "Partnerzy pojawią się wkrótce. Organizator kończy przygotowania, zajrzyj tu ponownie.";

export const STAGE_OF_STEP: Record<ChecklistStepKey, StageKey> = {
  podstawy: "start",
  strona: "start",
  wyglad: "start",
  bilety: "start",
  publikacja: "start",
  program: "program",
  prelegenci: "program",
  partnerzy: "partnerzy",
  zadania: "partnerzy",
  nagrody: "partnerzy",
  mixer: "partnerzy",
  posilki: "dzien",
  strefy: "dzien",
};

/**
 * Stan etapu:
 * - done: zamknięty (start: opublikowane; program/partnerzy: widoczne dla uczestników; dzień/po: minął),
 * - ready: wymagane kroki uzupełnione, można zamknąć,
 * - in_progress / todo: coś jest albo nic nie ma,
 * - upcoming: etap informacyjny, jeszcze przed nami.
 */
export type StageState = "done" | "ready" | "in_progress" | "todo" | "upcoming";

export type EventStage = {
  key: StageKey;
  title: string;
  steps: ChecklistStep[];
  state: StageState;
  /** Krótki opis stanu przy etapie (np. „Ukryte do premiery”). */
  stateLabel: string;
  /** Co zobaczy uczestnik po zamknięciu etapu. */
  attendeeEffect: string;
  /** Co działa na stronie organizatora albo w Eventro (opcjonalnie). */
  siteEffect?: string;
  /** Premiera: treść ukrywana do zamknięcia etapu. */
  premiere?: { kind: PremiereKind; hidden: boolean; releasedAt: string | null };
};

export type StageContext = PremiereFields & {
  status: string;
  startsAt: string | null;
  endsAt: string | null;
  ownSite: boolean;
  gamification?: boolean;
  mixer?: boolean;
  meals?: boolean;
  zones?: boolean;
  /** Bieżący czas (ms); domyślnie teraz. */
  now?: number;
};

export const STAGE_TITLES: Record<StageKey, string> = {
  start: "Start zapisów",
  program: "Program",
  partnerzy: "Partnerzy i atrakcje",
  dzien: "Dzień wydarzenia",
  po: "Po wydarzeniu",
};

function progressState(steps: ChecklistStep[]): Exclude<StageState, "done" | "upcoming"> {
  const required = steps.filter((s) => !s.optional);
  const counted = required.length > 0 ? required : steps;
  if (counted.length === 0 || counted.every((s) => s.done)) return "ready";
  return steps.some((s) => s.done) ? "in_progress" : "todo";
}

function list(parts: (string | false | null | undefined)[]): string {
  const xs = parts.filter(Boolean) as string[];
  if (xs.length <= 1) return xs.join("");
  return `${xs.slice(0, -1).join(", ")} i ${xs[xs.length - 1]}`;
}

/** Etapy z kroków planu przygotowań. Etap bez kroków jest pomijany, chyba że ukrywa treść. */
export function computeEventStages(checklist: Checklist, ctx: StageContext): EventStage[] {
  const by = (key: StageKey) => checklist.steps.filter((s) => STAGE_OF_STEP[s.key] === key);
  const now = ctx.now ?? Date.now();
  const published = ctx.status !== "draft";
  const started = ctx.startsAt ? Date.parse(ctx.startsAt) <= now : false;
  const ended = ctx.endsAt ? Date.parse(ctx.endsAt) <= now : false;
  const stages: EventStage[] = [];

  // 1. Start zapisów — publikacja zamyka etap; wymagane są tylko jego kroki.
  const startSteps = by("start");
  const startState: StageState = published ? "done" : progressState(startSteps.filter((s) => s.key !== "publikacja"));
  stages.push({
    key: "start",
    title: STAGE_TITLES.start,
    steps: startSteps,
    state: startState,
    stateLabel:
      startState === "done" ? "Zapisy działają" : startState === "ready" ? "Gotowe do publikacji" : "Do uzupełnienia",
    attendeeEffect: ctx.ownSite
      ? "Zapisuje się z Twojej strony, dostaje mail z kodem QR i dostęp do panelu uczestnika."
      : "Zapisuje się na stronie wydarzenia, dostaje mail z kodem QR i dostęp do panelu uczestnika.",
    siteEffect: ctx.ownSite
      ? "Formularz rejestracji na Twojej stronie zaczyna działać."
      : "Strona wydarzenia jest publiczna.",
  });

  // 2–3. Etapy z premierą.
  const premiereStage = (
    key: "program" | "partnerzy",
    kind: PremiereKind,
    hidden: boolean,
    releasedAt: string | null,
    attendeeEffect: string,
    siteEffect?: string,
  ) => {
    const steps = by(key);
    if (steps.length === 0 && !hidden) return;
    const state: StageState = hidden ? progressState(steps) : "done";
    stages.push({
      key,
      title: STAGE_TITLES[key],
      steps,
      state,
      stateLabel: hidden
        ? state === "ready"
          ? "Gotowe do premiery · ukryte przed uczestnikami"
          : "Ukryte przed uczestnikami"
        : "Widoczne dla uczestników",
      attendeeEffect,
      siteEffect,
      premiere: { kind, hidden, releasedAt },
    });
  };

  premiereStage(
    "program",
    "program",
    !isProgramVisible(ctx),
    ctx.program_released_at ?? null,
    "Widzi agendę i prelegentów, układa Moją agendę, a w trakcie zadaje pytania w Q&A.",
    ctx.ownSite
      ? "Agendę i prelegentów możesz osadzić na swojej stronie."
      : "Agenda i prelegenci pojawiają się na stronie wydarzenia.",
  );
  premiereStage(
    "partnerzy",
    "partners",
    !isPartnersVisible(ctx),
    ctx.partners_released_at ?? null,
    `Widzi ${list([
      "partnerów i ich stoiska",
      ctx.gamification && "zadania za punkty i ranking",
      ctx.mixer && "zapisy do Business Mixera",
    ])}.`,
    ctx.gamification || ctx.mixer
      ? "Premiera dotyczy partnerów. Zadania i Business Mixer mają własne przełączniki."
      : undefined,
  );

  // 4. Dzień wydarzenia — informacyjny, kroki posiłków i stref.
  const daySteps = by("dzien");
  const dayState: StageState = ended ? "done" : daySteps.length > 0 ? progressState(daySteps) : "upcoming";
  stages.push({
    key: "dzien",
    title: STAGE_TITLES.dzien,
    steps: daySteps,
    state: dayState,
    stateLabel: ended ? "Za nami" : started ? "Trwa" : dayState === "ready" ? "Przygotowane" : "Przed nami",
    attendeeEffect: `${list([
      "Wchodzi na kod QR",
      ctx.meals && "odbiera posiłki",
      ctx.zones && "wchodzi do stref",
      "w sesjach widzi „Teraz trwa”",
    ])}.`,
    siteEffect: "Recepcja i identyfikatory działają zawsze.",
  });

  // 5. Po wydarzeniu — informacyjny.
  stages.push({
    key: "po",
    title: STAGE_TITLES.po,
    steps: [],
    state: ended ? "done" : "upcoming",
    stateLabel: ended ? "Trwa obsługa po wydarzeniu" : "Przed nami",
    attendeeEffect: "Ma listę poznanych osób z przypomnieniem, do kogo się odezwać, i ocenia sesje.",
  });

  return stages;
}

/** Bieżący etap: pierwszy niezamknięty (do podświetlenia i rozwinięcia). */
export function currentStageKey(stages: EventStage[]): StageKey | null {
  return stages.find((s) => s.state !== "done" && s.state !== "upcoming")?.key ?? null;
}
