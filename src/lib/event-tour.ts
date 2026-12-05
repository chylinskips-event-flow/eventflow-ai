// Samouczek panelu wydarzenia: kroki przewodnika i zasada automatycznego startu. Client-safe.

export const TOUR_DONE_KEY = "eventro:tour-done";
export const TOUR_START_EVENT = "eventro:tour-start";

export type TourId = "panel" | "bilety" | "strona" | "recepcja";

/** Klucz „widziany” w localStorage (panel zachowuje dawny klucz). */
export const tourDoneKey = (id: TourId) => (id === "panel" ? TOUR_DONE_KEY : `${TOUR_DONE_KEY}:${id}`);

export type TourStep = {
  /** Wartość atrybutu data-tour elementu do podświetlenia; brak = karta bez podświetlenia. */
  target?: string;
  /** Zamiast data-tour: selektor CSS (np. zakładka #tickets-tab-kody). */
  selector?: string;
  title: string;
  text: string;
  /** Dopisek, gdy element jest schowany (telefon: menu pod ☰). */
  mobileHint?: string;
};

const MENU = "Na telefonie znajdziesz to w menu ☰ w lewym górnym rogu.";

export const TOUR_STEPS: TourStep[] = [
  {
    title: "Witaj w panelu wydarzenia",
    text: "W kilku krokach pokażemy, gdzie co jest. Możesz to pominąć i wrócić do samouczka w każdej chwili przyciskiem „Samouczek” u góry.",
  },
  {
    target: "event-card",
    title: "Twoje wydarzenie",
    text: "Nazwa i status: szkic, opublikowane, na żywo albo zakończone. Do listy wszystkich wydarzeń wrócisz na dole menu.",
    mobileHint: MENU,
  },
  {
    target: "nav:/",
    title: "Pulpit",
    text: "Najważniejsze liczby, sprawy do decyzji i checklista „Przygotuj wydarzenie” — zacznij od niej.",
    mobileHint: MENU,
  },
  {
    target: "nav:/settings",
    title: "Ustawienia",
    text: "Nazwa, daty, miejsce, publikacja, rejestracja (w tym obowiązkowe dane uczestnika), branding, domena i identyfikatory.",
    mobileHint: MENU,
  },
  {
    target: "nav:/content",
    title: "Strona wydarzenia",
    text: "Baner, opis i układ publicznej strony: kolejność bloków, nowe sekcje (wideo, opinie, odliczanie…) i ich wygląd.",
    mobileHint: MENU,
  },
  {
    target: "nav:/sessions",
    title: "Program",
    text: "W „Prelegentach” dodajesz osoby, a w „Agendzie” sesje z salami i godzinami. Przy sesji włączysz albo wyłączysz pytania z sali.",
    mobileHint: MENU,
  },
  {
    target: "nav:/tickets",
    title: "Bilety",
    text: "Typy biletów (bezpłatne i płatne), kody rabatowe i zamówienia. Bez biletów działa zwykła, bezpłatna rejestracja.",
    mobileHint: MENU,
  },
  {
    target: "nav:/attendees",
    title: "Uczestnicy",
    text: "Lista zapisanych, akceptacja zgłoszeń i import gości z pliku.",
    mobileHint: MENU,
  },
  {
    target: "nav:/reception",
    title: "Dzień wydarzenia",
    text: "Recepcja skanuje bilety i drukuje identyfikatory. Niżej: wejścia, posiłki, panel prowadzącego, Q&A i ankiety, komunikaty i galeria.",
    mobileHint: MENU,
  },
  {
    target: "top-actions",
    title: "Podgląd i udostępnianie",
    text: "„Podgląd” pokazuje stronę tak, jak zobaczą ją goście (także szkic). „Udostępnij” daje link i kod QR po publikacji.",
  },
  {
    target: "nav:/asystent",
    title: "Asystent AI",
    text: "Gdy nie wiesz, jak coś zrobić, zapytaj asystenta — zna dane tego wydarzenia i napisze też opis, mail czy post.",
    mobileHint: MENU,
  },
];

const BILETY_STEPS: TourStep[] = [
  {
    selector: "#tickets-tab-typy",
    title: "Typy biletów",
    text: "Każdy typ to osobna cena i pula miejsc, np. „Standard” i „VIP”. Cena 0 zł = bilet bezpłatny.",
  },
  {
    target: "tickets-add",
    title: "Dodaj typ biletu",
    text: "Nazwa, cena, limit miejsc i okno sprzedaży. Bez dat sprzedaż trwa od razu do końca rejestracji.",
  },
  {
    selector: "#tickets-tab-kody",
    title: "Kody rabatowe",
    text: "Kod procentowy albo kwotowy, z limitem użyć i terminem ważności.",
  },
  {
    selector: "#tickets-tab-zamowienia",
    title: "Zamówienia",
    text: "Kto kupił i za ile. Płatności przez Przelewy24 włączasz w zakładce „Płatności” w menu.",
  },
];

const STRONA_STEPS: TourStep[] = [
  {
    selector: "#content-tab-opis",
    title: "Sekcje opisu",
    text: "Baner i bloki tekstu części „O wydarzeniu” — dla kogo, co zyskasz, dlaczego warto.",
  },
  {
    selector: "#content-tab-strona",
    title: "Sekcje strony",
    text: "Układ całej strony: przeciągnij bloki i sekcje, ukryj zbędne, dodaj wideo, opinie, odliczanie albo logotypy. Ikona palety zmienia tło, szerokość i nazwę w menu.",
  },
  {
    target: "top-actions",
    title: "Zobacz efekt",
    text: "„Podgląd” otwiera stronę tak, jak zobaczą ją goście — także szkic przed publikacją.",
  },
];

const RECEPCJA_STEPS: TourStep[] = [
  {
    target: "reception-scan",
    title: "Skanuj QR",
    text: "Kamera telefonu albo laptopa odczytuje kod z biletu i od razu melduje osobę.",
  },
  {
    target: "reception-search",
    title: "Szukaj po nazwisku",
    text: "Gdy ktoś nie ma biletu przy sobie — znajdź go na liście i kliknij „Zamelduj”. Przy osobie wydrukujesz też identyfikator.",
  },
  {
    target: "reception-filter",
    title: "Kto już jest",
    text: "Filtr: „Wszyscy”, „Obecni” albo „Jeszcze nie” — kto jeszcze nie dotarł.",
  },
  {
    target: "reception-link",
    title: "Link dla obsługi",
    text: "Osobny link do recepcji dla wolontariuszy — bez dostępu do reszty panelu. Nowy link unieważnia stary.",
  },
];

export const TOURS: Record<TourId, TourStep[]> = {
  panel: TOUR_STEPS,
  bilety: BILETY_STEPS,
  strona: STRONA_STEPS,
  recepcja: RECEPCJA_STEPS,
};

export function isTourId(value: unknown): value is TourId {
  return typeof value === "string" && value in TOURS;
}

/** Start przewodnika strony bez kliknięcia: pierwszy raz na stronie, po przejściu (albo pominięciu) przewodnika po panelu. */
export function shouldAutoStartPageTour(input: { done: boolean; panelDone: boolean; automated: boolean; forced: boolean }): boolean {
  if (input.forced) return true;
  return !input.done && input.panelDone && !input.automated;
}

/** Start bez kliknięcia: tylko przy pierwszym wejściu i nie w testach automatycznych (chyba że wymuszony ?samouczek=1). */
export function shouldAutoStartTour(input: { done: boolean; automated: boolean; forced: boolean }): boolean {
  if (input.forced) return true;
  return !input.done && !input.automated;
}
