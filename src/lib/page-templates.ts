// Szablony strony wydarzenia (Strona wydarzenia → Sekcje strony → Szablony): styl strony, kolejność
// bloków stałych i sekcje. Treść wyliczona z danych wydarzenia (termin, miejsce, kroki rejestracji)
// pokazuje się od razu; przykładowe teksty do uzupełnienia trafiają na stronę ukryte, z oznaczeniem
// `template_example`, żeby nic niesprawdzonego nie pojawiło się publicznie. Czysta logika, client-safe.

import type { BuiltinBlockType, SectionType } from "@/lib/event-sections";
import { DEFAULT_SECTION_STYLE, type SectionStyle } from "@/lib/event-section-style";
import type { PageStyle } from "@/lib/event-page-style";
import { formatDateTimeRange } from "@/lib/format";
import type { RegisterIntro } from "@/lib/register-intro";

export type TemplateKey = "konferencja" | "warsztat" | "zaproszenie";

export type TemplateEvent = {
  name: string;
  starts_at: string | null;
  ends_at: string | null;
  timezone: string | null;
  location: string | null;
  event_type: string | null;
  requires_approval: boolean;
  /** Wydarzenie sprzedaje bilety (rejestracja przez kasę, nie formularz). */
  usesTickets: boolean;
};

export type TemplateSection = {
  kind: "section";
  type: SectionType;
  content: Record<string, unknown>;
  /** false = przykładowa treść do uzupełnienia (ukryta, oznaczona jako przykład). */
  enabled: boolean;
  style?: Partial<SectionStyle>;
};
export type TemplateBuiltin = {
  kind: "builtin";
  type: BuiltinBlockType;
  style?: Partial<SectionStyle>;
  intro?: RegisterIntro;
};
export type TemplateItem = TemplateSection | TemplateBuiltin;

export type PageTemplate = {
  key: TemplateKey;
  name: string;
  description: string;
  style: PageStyle;
  build: (event: TemplateEvent) => TemplateItem[];
};

/** Oznaczenie przykładowej treści w sekcji (znika, gdy organizator zapisze sekcję w edytorze). */
export const TEMPLATE_EXAMPLE_KEY = "template_example";

const section = (type: SectionType, content: Record<string, unknown>, enabled: boolean, style?: Partial<SectionStyle>): TemplateSection => ({
  kind: "section",
  type,
  content: enabled ? content : { ...content, [TEMPLATE_EXAMPLE_KEY]: true },
  enabled,
  ...(style ? { style } : {}),
});
const builtin = (type: BuiltinBlockType, extra: Omit<TemplateBuiltin, "kind" | "type"> = {}): TemplateBuiltin => ({ kind: "builtin", type, ...extra });

/** Pasek najważniejszych informacji z danych wydarzenia (tylko to, co jest wpisane). */
function facts(event: TemplateEvent, format: string): TemplateSection {
  const when = event.starts_at ? formatDateTimeRange(event.starts_at, event.ends_at, event.timezone ?? "Europe/Warsaw") : "";
  const items = [
    ...(when ? [{ label: "Termin", value: when.slice(0, 120) }] : []),
    ...(event.location ? [{ label: "Miejsce", value: event.location.slice(0, 120) }] : []),
    { label: "Formuła", value: (event.event_type || format).slice(0, 120) },
  ];
  return section("fakty", { items }, true);
}

/** Kroki rejestracji zgodne z tym, jak działa to wydarzenie (bilety / zatwierdzanie / zapis). */
export function registrationSteps(event: TemplateEvent): string {
  if (event.usesTickets) {
    return "1. Wybierz bilet.\n2. Podaj dane i opłać zamówienie.\n3. Bilet z kodem QR przyjdzie mailem.";
  }
  if (event.requires_approval) {
    return "1. Wypełnij formularz.\n2. Organizator sprawdzi zgłoszenie i potwierdzi je mailem.\n3. Po potwierdzeniu dostaniesz bilet z kodem QR.";
  }
  return "1. Wypełnij formularz.\n2. Bilet z kodem QR przyjdzie od razu mailem.\n3. Pokaż kod QR przy wejściu.";
}

const faqExample = (event: TemplateEvent, extra: { q: string; a: string }[]) =>
  section(
    "faq",
    {
      heading: "Najczęstsze pytania",
      items: [
        {
          q: "Gdzie odbywa się wydarzenie?",
          a: event.location ? `Wydarzenie odbywa się tutaj: ${event.location}.` : "Uzupełnij adres wydarzenia.",
        },
        ...extra,
      ],
    },
    false,
  );

export const PAGE_TEMPLATES: PageTemplate[] = [
  {
    key: "konferencja",
    name: "Konferencja",
    description: "Prelegenci, agenda i partnerzy w klasycznym układzie, z odliczaniem do startu i dojazdem.",
    style: { font: "nowoczesny", buttons: "zaokraglone", cards: "obramowane", hero: "kolor" },
    build: (event) => [
      facts(event, "Konferencja"),
      builtin("blok_opis"),
      section(
        "highlights",
        {
          heading: "Dlaczego warto *przyjść*",
          items: [
            { title: "Wiedza od praktyków", text: "Napisz, czego uczestnicy się dowiedzą.", icon: "lightbulb" },
            { title: "Rozmowy z ludźmi z branży", text: "Opisz, kogo spotkają na miejscu.", icon: "users" },
            { title: "Konkretne wnioski", text: "Napisz, co zabiorą ze sobą po wydarzeniu.", icon: "target" },
          ],
        },
        false,
      ),
      builtin("blok_prelegenci"),
      builtin("blok_agenda"),
      section("odliczanie", { heading: "Do startu zostało" }, true, { background: "szare" }),
      builtin("blok_partnerzy"),
      faqExample(event, [
        { q: "Czy dostanę fakturę?", a: "Uzupełnij odpowiedź." },
        { q: "Czy mogę przekazać bilet innej osobie?", a: "Uzupełnij odpowiedź." },
      ]),
      ...(event.location ? [section("dojazd", { heading: "Dojazd", address: event.location.slice(0, 200) }, true)] : []),
      builtin("blok_rejestracja"),
    ],
  },
  {
    key: "warsztat",
    name: "Warsztat",
    description: "Kameralne wydarzenie: czego się nauczysz, program, prowadzący i zapis z krokami obok formularza.",
    style: { font: "klasyczny", buttons: "pigulki", cards: "miekkie", hero: "jasny" },
    build: (event) => [
      facts(event, "Warsztat"),
      section(
        "bloki",
        {
          layout: "1-2",
          columns: [
            [{ kind: "naglowek", text: "Czego się *nauczysz*", size: "duzy" }],
            [
              {
                kind: "lista",
                text: "Pierwsza umiejętność do opisania\nDruga umiejętność\nTrzecia umiejętność",
                icon: "check",
              },
            ],
          ],
          images: [],
        },
        false,
        { eyebrow: "Program warsztatu" },
      ),
      builtin("blok_opis"),
      builtin("blok_agenda"),
      builtin("blok_prelegenci", { style: { title: "Prowadzący" } }),
      faqExample(event, [
        { q: "Co trzeba ze sobą zabrać?", a: "Uzupełnij odpowiedź." },
        { q: "Czy potrzebne jest doświadczenie?", a: "Uzupełnij odpowiedź." },
      ]),
      builtin("blok_rejestracja", {
        style: { eyebrow: "Zapisy" },
        intro: { heading: "Jak się *zapisać*", body: registrationSteps(event) },
      }),
    ],
  },
  {
    key: "zaproszenie",
    name: "Wydarzenie na zaproszenie",
    description: "Elegancki, jasny nagłówek ze znaczkiem, krótki opis, program i prośba o zaproszenie obok formularza.",
    style: {
      font: "elegancki",
      buttons: "pigulki",
      cards: "miekkie",
      hero: "jasny",
      hero_badge: "Wyłącznie na zaproszenie",
    },
    build: (event) => [
      facts(event, "Wydarzenie zamknięte"),
      section(
        "bloki",
        {
          layout: "1-2",
          columns: [
            [{ kind: "naglowek", text: "Spotkanie, na które *warto* przyjść", size: "duzy" }],
            [
              {
                kind: "tekst",
                text: "Opisz w kilku zdaniach, dla kogo jest wydarzenie i dlaczego liczba miejsc jest ograniczona.",
              },
            ],
          ],
          images: [],
        },
        false,
        { eyebrow: "O wydarzeniu" },
      ),
      section(
        "highlights",
        {
          items: [
            { title: "Dla kogo", text: "Opisz, kogo zapraszasz.", icon: "users" },
            { title: "Niewielka grupa", text: "Napisz, ile osób weźmie udział.", icon: "heart" },
            { title: "Na zaproszenie", text: "Wyjaśnij, jak przyznajesz miejsca.", icon: "shield" },
          ],
        },
        false,
      ),
      builtin("blok_agenda"),
      builtin("blok_prelegenci"),
      builtin("blok_partnerzy"),
      builtin("blok_rejestracja", {
        style: { eyebrow: "Zaproszenie" },
        intro: {
          heading: "Jak otrzymać *zaproszenie*?",
          body: registrationSteps(event),
          ...(event.usesTickets ? {} : { form_title: "Poproś o zaproszenie" }),
        },
      }),
    ],
  },
];

export const findTemplate = (key: string): PageTemplate | undefined => PAGE_TEMPLATES.find((t) => t.key === key);

/** Pełny styl sekcji z częściowego (szablon podaje tylko to, co zmienia). */
export const templateSectionStyle = (style: Partial<SectionStyle> | undefined): SectionStyle => ({
  ...DEFAULT_SECTION_STYLE,
  ...style,
});
