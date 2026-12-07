// Serie i edycje wydarzeń — czysta logika (bez I/O). Odczyt i zapis: src/lib/event-series.ts,
// kopia w bazie: funkcja clone_event_edition (migracja 20261206100000_event_series).

export const EDITION_COPY_OPTIONS = [
  { key: "tickets", label: "Bilety", description: "Typy biletów i ceny (bez sprzedaży). Okna sprzedaży zostaną przesunięte o różnicę terminów." },
  { key: "content", label: "Strona wydarzenia", description: "Sekcje strony, treści i ustawienia galerii (galeria nieopublikowana)." },
  { key: "agenda", label: "Agenda i prelegenci", description: "Sesje z prelegentami; godziny przesunięte o różnicę terminów." },
  { key: "partners", label: "Partnerzy", description: "Wizytówki partnerów (bez dostępów do panelu, materiałów i kontaktów)." },
  { key: "logistics", label: "Logistyka stoisk", description: "Katalog wyposażenia, termin zgłoszeń i okna montażu (przesunięte)." },
  { key: "access", label: "Posiłki i wejścia", description: "Posiłki i dodatkowe wejścia z nowymi linkami dla obsługi." },
  { key: "engagement", label: "Questy i nagrody", description: "Questy i nagrody. Questy stoisk kopiują się tylko razem z partnerami." },
  { key: "messages", label: "Szablony maili", description: "Treści maili do uczestników." },
] as const;

export type EditionCopyKey = (typeof EDITION_COPY_OPTIONS)[number]["key"];
export type EditionCopyOptions = Record<EditionCopyKey, boolean>;

/** Czego nowa edycja nigdy nie dostaje (lista na stronie, zgodna z clone_event_edition). */
export const EDITION_NEVER_COPIED = [
  "uczestnicy i zgłoszenia",
  "zamówienia i kody rabatowe",
  "zdjęcia z wydarzenia",
  "pytania, ankiety i oceny",
  "kontakty z networkingu i punkty",
  "dostępy partnerów i ich kontakty",
];

export function parseCopyOptions(form: FormData): EditionCopyOptions {
  return Object.fromEntries(
    EDITION_COPY_OPTIONS.map((o) => [o.key, form.get(`copy_${o.key}`) === "on"]),
  ) as EditionCopyOptions;
}

/** Rok (4 cyfry) w strefie wydarzenia. */
function yearIn(iso: string, timeZone: string | null): number {
  return Number(new Intl.DateTimeFormat("en", { year: "numeric", timeZone: timeZone ?? "Europe/Warsaw" }).format(new Date(iso)));
}

/**
 * Nazwa kolejnej edycji: rok poprzedniej edycji w nazwie zamieniony na nowy
 * („Forum 2026” → „Forum 2027”), a bez roku w nazwie — dopisany nowy rok.
 */
export function suggestEditionName(name: string, oldStart: string, newStart: string, timeZone: string | null): string {
  const oldYear = yearIn(oldStart, timeZone);
  const newYear = yearIn(newStart, timeZone);
  const trimmed = name.trim();
  const pattern = new RegExp(`\\b${oldYear}\\b`);
  if (pattern.test(trimmed)) return trimmed.replace(pattern, String(newYear));
  if (/\b(19|20)\d{2}\b/.test(trimmed)) return trimmed;
  return `${trimmed} ${newYear}`;
}

/** Nazwa serii z nazwy wydarzenia: bez roku na końcu/w środku („Forum 2026” → „Forum”). */
export function suggestSeriesName(name: string): string {
  const cleaned = name
    .replace(/\b(19|20)\d{2}\b/g, " ")
    .replace(/\s+/g, " ")
    .replace(/^[\s\-–—|·:,]+|[\s\-–—|·:,]+$/g, "")
    .trim();
  return (cleaned || name.trim()).slice(0, 120);
}

/** Domyślny termin kolejnej edycji: ten sam dzień i godzina za rok, ta sama długość. */
export function nextEditionDates(startsAt: string, endsAt: string): { startsAt: string; endsAt: string } {
  const start = new Date(startsAt);
  const end = new Date(endsAt);
  const next = new Date(start);
  next.setUTCFullYear(next.getUTCFullYear() + 1);
  return { startsAt: next.toISOString(), endsAt: new Date(next.getTime() + (end.getTime() - start.getTime())).toISOString() };
}

export type EditionRow = {
  id: string;
  name: string;
  slug: string;
  status: string;
  starts_at: string | null;
  attendees: number;
  checkedIn: number;
};

/** Edycje od najnowszej; frekwencja = obecni / zarejestrowani (null bez zarejestrowanych). */
export function sortEditions(rows: EditionRow[]): (EditionRow & { rate: number | null })[] {
  return [...rows]
    .sort((a, b) => (b.starts_at ?? "").localeCompare(a.starts_at ?? ""))
    .map((r) => ({ ...r, rate: r.attendees > 0 ? Math.round((r.checkedIn / r.attendees) * 100) : null }));
}

/**
 * Sesje nowej edycji odpowiadające sesjom źródła: ten sam tytuł i początek przesunięty o różnicę
 * początków wydarzeń (tak kopiuje je clone_event_edition). Zwraca id sesji w nowej edycji.
 */
export function matchShiftedSessions(
  source: { title: string; starts_at: string | null }[],
  copies: { id: string; title: string; starts_at: string | null }[],
  offsetMs: number,
): string[] {
  const key = (title: string, ms: number | null) => `${title}\u0000${ms ?? "brak"}`;
  const wanted = new Set(
    source.map((s) => key(s.title, s.starts_at ? new Date(s.starts_at).getTime() + offsetMs : null)),
  );
  return copies
    .filter((c) => wanted.has(key(c.title, c.starts_at ? new Date(c.starts_at).getTime() : null)))
    .map((c) => c.id);
}
