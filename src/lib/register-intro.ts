// Tekst obok rejestracji na stronie wydarzenia (blok stały „Rejestracja i bilety”):
// event_sections.content.intro = { heading?, body, form_title? }. Z treścią: po lewej nagłówek i tekst
// (np. kroki „Jak dołączyć”), po prawej formularz rejestracji albo bilety. Czysta logika, client-safe.

export type RegisterIntro = { heading?: string; body: string; form_title?: string };

export const REGISTER_INTRO_LIMITS = { heading: 120, body: 5000, form_title: 60 } as const;

const LABELS = { heading: "Nagłówek", body: "Treść", form_title: "Tytuł formularza" } as const;

export function validateRegisterIntro(raw: unknown): string | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return "Nieprawidłowe dane.";
  const r = raw as Record<string, unknown>;
  for (const key of Object.keys(REGISTER_INTRO_LIMITS) as (keyof typeof REGISTER_INTRO_LIMITS)[]) {
    const v = r[key];
    if (v === undefined || v === null) continue;
    if (typeof v !== "string") return `${LABELS[key]}: nieprawidłowa wartość.`;
    if (v.trim().length > REGISTER_INTRO_LIMITS[key]) return `${LABELS[key]} może mieć najwyżej ${REGISTER_INTRO_LIMITS[key]} znaków.`;
  }
  return null;
}

/** Z bazy albo formularza → intro albo null (pusta treść = rejestracja w dotychczasowym układzie). */
export function parseRegisterIntro(raw: unknown): RegisterIntro | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const r = raw as Record<string, unknown>;
  const text = (key: keyof typeof REGISTER_INTRO_LIMITS) =>
    typeof r[key] === "string" ? (r[key] as string).trim().slice(0, REGISTER_INTRO_LIMITS[key]) : "";
  const body = text("body");
  if (!body) return null;
  const heading = text("heading");
  const formTitle = text("form_title");
  return { body, ...(heading ? { heading } : {}), ...(formTitle ? { form_title: formTitle } : {}) };
}
