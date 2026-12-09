// Profil przygotowań wydarzenia (kreator scenariuszy) — czysta logika, client-safe, testowalna.
// Odpowiedzi organizatora zapisane w events.setup_profile; z nich powstaje plan kroków na pulpicie.

export type SiteMode = "eventro" | "own";
export type EntryMode = "free" | "approval" | "tickets";
export type OnsiteOption = "meals" | "zones";

export type SetupProfile = {
  site: SiteMode;
  entry: EntryMode;
  /** Agenda i prelegenci (Moja agenda, „Teraz trwa”, Q&A, panel prowadzącego). */
  program: boolean;
  partners: boolean;
  /** Zadania, ranking i nagrody. */
  gamification: boolean;
  /** Business Mixer (wymiana kontaktów działa zawsze). */
  mixer: boolean;
  /** Na miejscu: wydawanie posiłków, strefy wejścia. Recepcja i identyfikatory działają zawsze. */
  onsite: OnsiteOption[];
};

export const ONSITE_OPTIONS: OnsiteOption[] = ["meals", "zones"];

const SITE: SiteMode[] = ["eventro", "own"];
const ENTRY: EntryMode[] = ["free", "approval", "tickets"];

/** Profil z bazy (jsonb) albo null, gdy kreator nie był wypełniony lub dane są niepełne. */
export function parseSetupProfile(raw: unknown): SetupProfile | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const r = raw as Record<string, unknown>;
  if (!SITE.includes(r.site as SiteMode) || !ENTRY.includes(r.entry as EntryMode)) return null;
  const onsite = Array.isArray(r.onsite)
    ? ONSITE_OPTIONS.filter((o) => (r.onsite as unknown[]).includes(o))
    : [];
  return {
    site: r.site as SiteMode,
    entry: r.entry as EntryMode,
    program: r.program === true,
    partners: r.partners === true,
    gamification: r.gamification === true,
    mixer: r.mixer === true,
    onsite,
  };
}

/** Domyślne odpowiedzi kreatora wyliczone z tego, co już jest w wydarzeniu. */
export function suggestSetupProfile(d: {
  externalSiteUrl: string | null;
  requiresApproval: boolean;
  ticketTypes: number;
  partners: number;
  quests: number;
  mixers: number;
  meals: number;
  accessLevels: number;
}): SetupProfile {
  return {
    site: d.externalSiteUrl ? "own" : "eventro",
    entry: d.ticketTypes > 0 ? "tickets" : d.requiresApproval ? "approval" : "free",
    // Większość wydarzeń ma program — domyślnie tak, organizator odznaczy, jeśli nie.
    program: true,
    partners: d.partners > 0,
    gamification: d.quests > 0,
    mixer: d.mixers > 0,
    onsite: [...(d.meals > 0 ? (["meals"] as const) : []), ...(d.accessLevels > 0 ? (["zones"] as const) : [])],
  };
}

/** Krótkie podsumowanie scenariusza (nagłówek planu). */
export function describeSetupProfile(p: SetupProfile): string {
  const parts = [
    p.site === "own" ? "własna strona" : "strona w Eventro",
    p.entry === "tickets" ? "bilety" : p.entry === "approval" ? "rejestracja z akceptacją" : "bezpłatna rejestracja",
  ];
  if (p.program) parts.push("agenda");
  if (p.partners) parts.push("partnerzy");
  if (p.gamification) parts.push("grywalizacja");
  if (p.mixer) parts.push("Business Mixer");
  if (p.onsite.includes("meals")) parts.push("posiłki");
  if (p.onsite.includes("zones")) parts.push("strefy wejścia");
  return parts.join(" · ");
}
