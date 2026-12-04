// Samouczek panelu wydarzenia: kroki przewodnika i zasada automatycznego startu. Client-safe.

export const TOUR_DONE_KEY = "eventro:tour-done";
export const TOUR_START_EVENT = "eventro:tour-start";

export type TourStep = {
  /** Wartość atrybutu data-tour elementu do podświetlenia; brak = karta bez podświetlenia. */
  target?: string;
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

/** Start bez kliknięcia: tylko przy pierwszym wejściu i nie w testach automatycznych (chyba że wymuszony ?samouczek=1). */
export function shouldAutoStartTour(input: { done: boolean; automated: boolean; forced: boolean }): boolean {
  if (input.forced) return true;
  return !input.done && !input.automated;
}
