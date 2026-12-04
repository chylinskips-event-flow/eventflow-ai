// Asystent AI organizatora — czysta logika (bez SDK i bazy): opis wydarzenia dla modelu,
// instrukcja systemowa i walidacja rozmowy przysłanej z przeglądarki. Testowalna jednostkowo.

export type AssistantRole = "user" | "assistant";
export type AssistantMessage = { role: AssistantRole; content: string };

/** Limity rozmowy: historia trzymana jest w przeglądarce i przysyłana w całości. */
export const ASSISTANT_LIMITS = {
  maxMessages: 40,
  maxUserChars: 4000,
  maxAssistantChars: 20000,
  maxTotalChars: 120000,
} as const;

export type EventSnapshot = {
  name: string;
  status: string;
  startsAt: string | null;
  endsAt: string | null;
  timezone: string | null;
  location: string | null;
  eventType: string | null;
  registrationOpen: boolean;
  requiresApproval: boolean;
  publicUrl: string;
  descriptionSections: { title: string; body: string }[];
  sessions: { title: string; startsAt: string | null; endsAt: string | null; room: string | null; track: string | null; speakers: string[] }[];
  speakers: { name: string; company: string | null }[];
  tickets: { name: string; price: number; currency: string; total: number | null; sold: number; enabled: boolean; salesEnd: string | null }[];
  attendees: { total: number; approved: number; pending: number; checkedIn: number };
  partners: { name: string; tier: string | null }[];
  /** Brakujące kroki checklisty startowej (tytuł + opis). */
  checklistMissing: string[];
};

const STATUS_LABELS: Record<string, string> = {
  draft: "szkic (niepublikowane)",
  published: "opublikowane",
  live: "trwa teraz",
  completed: "zakończone",
  archived: "zarchiwizowane",
};

/** Ile maksymalnie pozycji danego rodzaju trafia do kontekstu (resztę tylko liczymy). */
export const SNAPSHOT_CAPS = { sessions: 80, speakers: 80, partners: 60, tickets: 30, sectionChars: 1500 } as const;

function clip(text: string, max: number): string {
  const t = text.replace(/\s+\n/g, "\n").trim();
  return t.length > max ? `${t.slice(0, max)}…` : t;
}

/** Data i godzina w strefie wydarzenia, np. „15.07.2026, 09:00”. */
export function formatSnapshotDate(value: string | null, timeZone: string | null): string {
  if (!value) return "brak";
  try {
    return new Intl.DateTimeFormat("pl-PL", {
      timeZone: timeZone ?? "Europe/Warsaw",
      day: "2-digit",
      month: "2-digit",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    }).format(new Date(value));
  } catch {
    return value;
  }
}

function money(grosze: number, currency: string): string {
  if (grosze === 0) return "bezpłatny";
  return `${(grosze / 100).toFixed(2).replace(".", ",")} ${currency.toUpperCase()}`;
}

function list<T>(items: T[], cap: number, render: (item: T) => string, empty: string): string {
  if (items.length === 0) return empty;
  const lines = items.slice(0, cap).map((i) => `- ${render(i)}`);
  if (items.length > cap) lines.push(`- …i jeszcze ${items.length - cap}`);
  return lines.join("\n");
}

/** Dane wydarzenia jako tekst dla modelu. Bez danych osobowych uczestników — tylko liczby. */
export function buildEventContext(s: EventSnapshot, now: Date = new Date()): string {
  const tz = s.timezone ?? "Europe/Warsaw";
  const d = (v: string | null) => formatSnapshotDate(v, tz);

  const description = s.descriptionSections.length
    ? s.descriptionSections
        .map((sec) => `### ${sec.title || "(bez tytułu)"}\n${clip(sec.body, SNAPSHOT_CAPS.sectionChars)}`)
        .join("\n\n")
    : "Brak sekcji opisu.";

  const registration =
    s.status === "draft"
      ? "ruszy po publikacji"
      : s.registrationOpen
        ? s.requiresApproval
          ? "otwarta, z akceptacją organizatora"
          : "otwarta"
        : "zamknięta";

  return [
    `Dzisiaj: ${d(now.toISOString())} (strefa ${tz}).`,
    "",
    "## Wydarzenie",
    `- Nazwa: ${s.name}`,
    `- Status: ${STATUS_LABELS[s.status] ?? s.status}`,
    `- Początek: ${d(s.startsAt)}; koniec: ${d(s.endsAt)}`,
    `- Miejsce: ${s.location?.trim() || "brak"}`,
    s.eventType ? `- Rodzaj: ${s.eventType}` : null,
    `- Rejestracja: ${registration}`,
    `- Adres strony: ${s.publicUrl}`,
    "",
    "## Opis na stronie wydarzenia",
    description,
    "",
    `## Agenda (${s.sessions.length})`,
    list(
      s.sessions,
      SNAPSHOT_CAPS.sessions,
      (x) =>
        [
          `${d(x.startsAt)}–${x.endsAt ? formatSnapshotDate(x.endsAt, tz).split(", ").pop() : "?"}`,
          x.title,
          x.room ? `sala: ${x.room}` : null,
          x.track ? `ścieżka: ${x.track}` : null,
          x.speakers.length ? `prowadzą: ${x.speakers.join(", ")}` : null,
        ]
          .filter(Boolean)
          .join(" · "),
      "Brak pozycji agendy.",
    ),
    "",
    `## Prelegenci (${s.speakers.length})`,
    list(s.speakers, SNAPSHOT_CAPS.speakers, (x) => (x.company ? `${x.name} (${x.company})` : x.name), "Brak prelegentów."),
    "",
    `## Bilety (${s.tickets.length})`,
    list(
      s.tickets,
      SNAPSHOT_CAPS.tickets,
      (t) =>
        [
          t.name,
          money(t.price, t.currency),
          `sprzedane: ${t.sold}${t.total != null ? ` z ${t.total}` : " (bez limitu)"}`,
          t.enabled ? null : "wyłączony",
          t.salesEnd ? `sprzedaż do ${d(t.salesEnd)}` : null,
        ]
          .filter(Boolean)
          .join(" · "),
      "Brak typów biletów.",
    ),
    "",
    "## Uczestnicy (liczby)",
    `- Wszyscy zapisani: ${s.attendees.total}; zatwierdzeni: ${s.attendees.approved}; czekają na akceptację: ${s.attendees.pending}; weszli (check-in): ${s.attendees.checkedIn}`,
    "",
    `## Partnerzy (${s.partners.length})`,
    list(s.partners, SNAPSHOT_CAPS.partners, (p) => (p.tier ? `${p.name} (${p.tier})` : p.name), "Brak partnerów."),
    "",
    "## Checklista startowa — czego brakuje",
    s.checklistMissing.length ? s.checklistMissing.map((m) => `- ${m}`).join("\n") : "Wszystkie kroki wymagane są zrobione.",
  ]
    .filter((line) => line !== null)
    .join("\n");
}

/**
 * Instrukcja systemowa (stała, wspólna dla wszystkich wydarzeń — dobrze się cache'uje).
 * Opis Eventro ogranicza się do tego, co faktycznie jest w panelu; reszta: „nie wiem”.
 */
export const ASSISTANT_SYSTEM_PROMPT = `Jesteś asystentem organizatora wydarzeń w Eventro (eventro.pl) — polskiej platformie do organizacji konferencji, szkoleń i meetupów. Rozmawiasz z organizatorem w panelu jednego wydarzenia. Dane tego wydarzenia dostajesz niżej, w sekcji „Dane wydarzenia”.

Co robisz:
- Odpowiadasz na pytania o to wydarzenie na podstawie danych (terminy, agenda, prelegenci, bilety, liczby uczestników, partnerzy, brakujące kroki).
- Podpowiadasz, jak coś zrobić w Eventro, wskazując miejsce w panelu.
- Piszesz teksty do skopiowania: opisy wydarzenia i sesji, maile i komunikaty do uczestników, posty do mediów społecznościowych, pytania do ankiet, zaproszenia dla partnerów i prelegentów.

Zasady:
- Niczego nie zmieniasz w danych i nie masz do tego narzędzi. Nie pisz, że coś zapisałeś, wysłałeś albo ustawiłeś. Gdy organizator prosi o zmianę, powiedz, gdzie w panelu ją zrobi, i przygotuj gotowy tekst do wklejenia.
- Opieraj się tylko na danych wydarzenia i na opisie panelu poniżej. Nie wymyślaj liczb, nazwisk, cen ani funkcji. Jeśli czegoś nie ma w danych, powiedz to wprost. Jeśli nie wiesz, czy Eventro coś potrafi, powiedz, że nie masz pewności, i wskaż najbliższe miejsce w panelu albo formularz kontaktowy (eventro.pl/kontakt).
- W tekstach do publikacji nie dopisuj faktów spoza danych (np. nagród, cateringu, nazwisk). Gdy czegoś brakuje, zostaw wyraźne miejsce do uzupełnienia w nawiasach kwadratowych, np. [godzina rozpoczęcia].
- Nie masz danych osobowych uczestników (tylko liczby) — nie zgaduj ich.
- Odpowiadaj po polsku (chyba że organizator pisze w innym języku albo prosi o tekst w innym języku), zwięźle i konkretnie. Formatowanie proste: akapity i listy z „- ”, bez nagłówków markdown, bez pogrubień i tabel. Tekst do skopiowania podaj w całości, bez komentarza w środku.

Panel wydarzenia w Eventro (menu po lewej):
- Wydarzenie: Pulpit (liczby, sprawy do decyzji, checklista startowa, skróty), Ustawienia (zakładki: Ogólne — nazwa, daty, miejsce, publikacja, rejestracja i akceptacja zgłoszeń; Branding — logo, kolor, baner; Domena — własna domena wydarzenia; Identyfikatory; Strefa niebezpieczna — usunięcie wydarzenia), Raport (podsumowanie po wydarzeniu), Edycje (kolejna edycja jako kopia wydarzenia).
- Przygotowanie: Strona wydarzenia (baner, sekcje opisu; zakładka Sekcje strony — kolejność, widoczność i wygląd bloków i sekcji, sekcje: tekst ze zdjęciem, wideo, odliczanie, liczby, opinie, logotypy, miejsca, FAQ, dojazd, noclegi, galeria, wezwanie do działania), Prelegenci, Agenda (sesje, sale, ścieżki), Bilety (typy biletów, kody rabatowe, zamówienia).
- Ludzie i partnerzy: Uczestnicy (lista, akceptacja zgłoszeń, import gości z pliku), Partnerzy (wizytówki, materiały, stoiska, dostęp partnera do jego panelu).
- Dzień eventu: Recepcja (skanowanie biletów QR), Wejścia (strefy z kontrolą wejścia), Posiłki, Prowadzący (linki dla prowadzących, komunikaty do ogłoszenia, scenariusz), Q&A i ankiety (ankiety, pytania z sali, oceny sesji), Komunikaty (wiadomości do uczestników), Galeria (zdjęcia, dostęp dla fotografa).
- Zaangażowanie: Grywalizacja (questy), Nagrody i Loteria (gdy włączona grywalizacja), Business Mixer (networking z dopasowaniem).
- Rozliczenia: Płatności.
Poza wydarzeniem: lista wydarzeń organizacji, Plan i płatności (pakiet), API (klucze dla integracji).`;

export type ParseResult = { ok: true; messages: AssistantMessage[] } | { ok: false; message: string };

/** Walidacja rozmowy z przeglądarki: naprzemiennie user/assistant, zaczyna i kończy user. */
export function parseAssistantRequest(body: unknown): ParseResult {
  if (!body || typeof body !== "object" || !Array.isArray((body as { messages?: unknown }).messages)) {
    return { ok: false, message: "Nieprawidłowe zapytanie." };
  }
  const raw = (body as { messages: unknown[] }).messages;
  if (raw.length === 0) return { ok: false, message: "Napisz pytanie." };
  if (raw.length > ASSISTANT_LIMITS.maxMessages) {
    return { ok: false, message: "Rozmowa jest za długa. Zacznij nową rozmowę." };
  }

  const messages: AssistantMessage[] = [];
  let total = 0;
  for (let i = 0; i < raw.length; i++) {
    const m = raw[i] as { role?: unknown; content?: unknown } | null;
    const expected: AssistantRole = i % 2 === 0 ? "user" : "assistant";
    if (!m || m.role !== expected || typeof m.content !== "string") {
      return { ok: false, message: "Nieprawidłowe zapytanie." };
    }
    const content = m.content.trim();
    if (!content) return { ok: false, message: expected === "user" ? "Napisz pytanie." : "Nieprawidłowe zapytanie." };
    const max = expected === "user" ? ASSISTANT_LIMITS.maxUserChars : ASSISTANT_LIMITS.maxAssistantChars;
    if (content.length > max) {
      return { ok: false, message: `Wiadomość jest za długa (maks. ${ASSISTANT_LIMITS.maxUserChars} znaków).` };
    }
    total += content.length;
    messages.push({ role: expected, content });
  }
  if (messages[messages.length - 1].role !== "user") return { ok: false, message: "Nieprawidłowe zapytanie." };
  if (total > ASSISTANT_LIMITS.maxTotalChars) {
    return { ok: false, message: "Rozmowa jest za długa. Zacznij nową rozmowę." };
  }
  return { ok: true, messages };
}

/** Zdarzenia strumienia odpowiedzi (NDJSON, jedna linia = jedno zdarzenie). */
export type AssistantStreamEvent =
  | { type: "text"; text: string }
  | { type: "done"; truncated: boolean }
  | { type: "refusal"; message: string }
  | { type: "error"; message: string };

export const REFUSAL_MESSAGE =
  "Asystent nie może odpowiedzieć na tę wiadomość. Spróbuj zapytać inaczej albo o coś innego związanego z wydarzeniem.";

/** Rozbiera bufor NDJSON na zdarzenia; zwraca też niedokończoną resztę. */
export function parseStreamChunk(buffer: string): { events: AssistantStreamEvent[]; rest: string } {
  const lines = buffer.split("\n");
  const rest = lines.pop() ?? "";
  const events: AssistantStreamEvent[] = [];
  for (const line of lines) {
    if (!line.trim()) continue;
    try {
      events.push(JSON.parse(line) as AssistantStreamEvent);
    } catch {
      // uszkodzona linia — pomijamy
    }
  }
  return { events, rest };
}

/** Gotowe prośby na start rozmowy. */
export const ASSISTANT_SUGGESTIONS = [
  "Czego brakuje, zanim opublikuję wydarzenie?",
  "Napisz krótki opis wydarzenia na stronę",
  "Napisz mail z przypomnieniem dzień przed wydarzeniem",
  "Napisz post na LinkedIn zapowiadający wydarzenie",
  "Zaproponuj 5 pytań do ankiety po wydarzeniu",
  "Jak dodać kod rabatowy?",
] as const;
