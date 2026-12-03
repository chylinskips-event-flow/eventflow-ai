import {
  BadgeCheck,
  CalendarRange,
  Camera,
  Gamepad2,
  Handshake,
  IdCard,
  LayoutTemplate,
  MessagesSquare,
  ScanLine,
  Sparkles,
  Ticket,
  UserPlus,
  UtensilsCrossed,
  type LucideIcon,
} from "lucide-react";
import type { FeatureKey } from "@/lib/entitlements-core";

// Moduły Eventro na stronie głównej i na /funkcje. Każdy punkt odpowiada funkcji, która
// działa w aplikacji (sprawdzone w kodzie). Pakiet, od którego funkcja jest dostępna, liczy się
// z bazy (plans.features) — tu tylko klucz funkcji; brak klucza = w każdym pakiecie.

export type EventPhase = "przed" | "w-dniu" | "na-sali" | "po";

export const PHASES: { key: EventPhase; title: string; lead: string }[] = [
  { key: "przed", title: "Przed wydarzeniem", lead: "Strona, rejestracja i bilety gotowe w jedno popołudnie." },
  { key: "w-dniu", title: "W dniu wydarzenia", lead: "Sprawne wejście, identyfikatory, posiłki i strefy." },
  { key: "na-sali", title: "Na sali", lead: "Pytania z sali, rozmowy z właściwymi osobami i grywalizacja." },
  { key: "po", title: "Po wydarzeniu", lead: "Zdjęcia dla uczestników i kontakty dla partnerów." },
];

export type MarketingPoint = { text: string; feature?: FeatureKey };

export type MarketingModule = {
  id: string;
  phase: EventPhase;
  icon: LucideIcon;
  title: string;
  lead: string;
  points: MarketingPoint[];
  /** Funkcja planu dla całego modułu (null = w każdym pakiecie). */
  feature: FeatureKey | null;
  image: { src: string; alt: string; kind: "desktop" | "phone" };
};

export const MODULES: MarketingModule[] = [
  {
    id: "strona-wydarzenia",
    phase: "przed",
    icon: LayoutTemplate,
    title: "Strona wydarzenia w Twoich barwach",
    lead: "Gotowa strona z agendą, prelegentami i biletami — w kolorze i z logo wydarzenia.",
    points: [
      { text: "Kolor akcentu i logo na stronie, w mailach i na identyfikatorach" },
      { text: "Agenda, prelegenci i partnerzy aktualizowani z panelu" },
      { text: "Sekcje treści: opis, najważniejsze punkty, FAQ, dojazd i nocleg", feature: "page_builder" },
      { text: "Własny adres w domenie Eventro, np. nazwa.eventro.pl", feature: "subdomains" },
    ],
    feature: null,
    image: { src: "/funkcje/strona-wydarzenia.webp", alt: "Strona wydarzenia z nagłówkiem w kolorze wydarzenia", kind: "desktop" },
  },
  {
    id: "rejestracja",
    phase: "przed",
    icon: UserPlus,
    title: "Rejestracja bez aplikacji",
    lead: "Uczestnik zapisuje się przez link — kod QR do wejścia dostaje mailem.",
    points: [
      { text: "Formularz zapisu ze zgodami RODO, także z telefonu" },
      { text: "Zatwierdzanie zgłoszeń przez organizatora, gdy liczba miejsc jest ograniczona" },
      { text: "Mail z kodem QR i linkiem do panelu uczestnika; nowy link jednym kliknięciem" },
      { text: "Import listy gości z pliku i wysyłka biletów z panelu" },
    ],
    feature: "registration",
    image: { src: "/funkcje/rejestracja.webp", alt: "Formularz rejestracji na telefonie", kind: "phone" },
  },
  {
    id: "bilety",
    phase: "przed",
    icon: Ticket,
    title: "Bilety i płatności",
    lead: "Bilety bezpłatne i płatne, z pulą miejsc, oknem sprzedaży i kodami rabatowymi.",
    points: [
      { text: "Typy biletów z pulą miejsc i terminem sprzedaży" },
      { text: "Sprzedaż przez Przelewy24 — pieniądze trafiają na konto organizatora", feature: "tickets_paid" },
      { text: "Kody rabatowe procentowe i kwotowe", feature: "tickets_paid" },
      { text: "Rezerwacja miejsca na czas płatności — bez sprzedaży ponad pulę" },
    ],
    feature: "tickets_free",
    image: { src: "/funkcje/bilety.webp", alt: "Panel biletów z typami biletów i sprzedażą", kind: "desktop" },
  },
  {
    id: "recepcja",
    phase: "w-dniu",
    icon: ScanLine,
    title: "Recepcja i skaner QR",
    lead: "Meldowanie w kilka sekund — skanerem w telefonie albo z listy.",
    points: [
      { text: "Skaner kodów QR w przeglądarce telefonu" },
      { text: "Lista z wyszukiwaniem i licznikiem obecnych" },
      { text: "Link dla obsługi recepcji — bez zakładania kont, do odwołania jednym kliknięciem" },
    ],
    feature: "reception_checkin",
    image: { src: "/funkcje/recepcja.webp", alt: "Panel recepcji z licznikiem obecności", kind: "desktop" },
  },
  {
    id: "identyfikatory",
    phase: "w-dniu",
    icon: IdCard,
    title: "Identyfikatory do druku",
    lead: "Plik PDF z identyfikatorami dla wszystkich uczestników — gotowy do drukarki.",
    points: [
      { text: "Format A6 z kodem QR, imieniem, firmą i stanowiskiem" },
      { text: "Logo, kolor wydarzenia i własne tło" },
      { text: "Podgląd przed pobraniem" },
    ],
    feature: "badges",
    image: { src: "/funkcje/identyfikatory.webp", alt: "Podgląd identyfikatora w kolorze wydarzenia", kind: "desktop" },
  },
  {
    id: "posilki-strefy",
    phase: "w-dniu",
    icon: UtensilsCrossed,
    title: "Posiłki i strefy wejścia",
    lead: "Lunch, bankiet czy strefa VIP — wydawane i sprawdzane po kodzie QR uczestnika.",
    points: [
      { text: "Wydawanie posiłków przez obsługę z linku, bez podwójnego wydania" },
      { text: "Strefy wejścia z listą uprawnionych osób" },
      { text: "Rozliczenie posiłków z lokalem w pliku CSV" },
    ],
    feature: null,
    image: { src: "/funkcje/posilki.webp", alt: "Panel posiłków z licznikiem wydanych", kind: "desktop" },
  },
  {
    id: "panel-uczestnika",
    phase: "na-sali",
    icon: CalendarRange,
    title: "Panel uczestnika w telefonie",
    lead: "Kod QR, agenda i wszystko o wydarzeniu w jednym miejscu — bez instalowania aplikacji.",
    points: [
      { text: "„Co teraz trwa” i własna „Moja agenda”" },
      { text: "Kod QR do wejścia zawsze pod ręką" },
      { text: "Prelegenci, partnerzy i ich oferty" },
    ],
    feature: null,
    image: { src: "/funkcje/panel-uczestnika.webp", alt: "Panel uczestnika na telefonie z kodem QR", kind: "phone" },
  },
  {
    id: "qa-ankiety",
    phase: "na-sali",
    icon: MessagesSquare,
    title: "Q&A, ankiety i oceny sesji",
    lead: "Publiczność zadaje pytania i głosuje, prowadzący widzi je na bieżąco.",
    points: [
      { text: "Pytania z sali z głosowaniem — najważniejsze na górze" },
      { text: "Ankiety na żywo i oceny sesji" },
      { text: "Ekran rzutnika i osobny panel dla prowadzącego" },
    ],
    feature: "live_qa",
    image: { src: "/funkcje/qa.webp", alt: "Ekran rzutnika z pytaniami z sali", kind: "desktop" },
  },
  {
    id: "business-mixer",
    phase: "na-sali",
    icon: Handshake,
    title: "Business Mixer",
    lead: "Rundy rozmów przy stolikach — każdy pozna nowe osoby, a nie te same co rundę.",
    points: [
      { text: "Automatyczny plan stolików na kolejne rundy, bez powtarzania tych samych par" },
      { text: "Pytania na rozpoczęcie rozmowy przy każdym stoliku" },
      { text: "Ekran rzutnika z licznikiem czasu; uczestnik widzi swój stolik w telefonie" },
    ],
    feature: "business_mixer",
    image: { src: "/funkcje/mixer.webp", alt: "Ekran rzutnika Business Mixera ze stolikami", kind: "desktop" },
  },
  {
    id: "networking",
    phase: "na-sali",
    icon: Sparkles,
    title: "Networking z dopasowaniem AI",
    lead: "Na wydarzeniu uczestnik widzi, z kim warto porozmawiać i dlaczego — odnajduje tę osobę i wymienia kontakt na miejscu.",
    points: [
      { text: "Dopasowania AI na podstawie profili i celów uczestników, z uzasadnieniem" },
      { text: "Pierwsze pytanie do rozmowy przy każdej podpowiedzi" },
      { text: "Wymiana kontaktów kodem QR i prośby o kontakt za zgodą obu stron" },
      { text: "Dzień po wydarzeniu mail z listą nawiązanych kontaktów" },
    ],
    feature: null,
    image: { src: "/funkcje/networking.webp", alt: "Polecane kontakty z uzasadnieniem dopasowania na telefonie", kind: "phone" },
  },
  {
    id: "grywalizacja",
    phase: "na-sali",
    icon: Gamepad2,
    title: "Grywalizacja",
    lead: "Zadania i punkty, które zachęcają do odwiedzin stoisk, sesji i rozmów.",
    points: [
      { text: "Zadania, punkty, poziomy i ranking uczestników" },
      { text: "Nagrody wymieniane za punkty", feature: "gamification_rewards" },
      { text: "Loteria wśród uczestników", feature: "gamification_rewards" },
    ],
    feature: "gamification",
    image: { src: "/funkcje/grywalizacja.webp", alt: "Ranking uczestników na telefonie", kind: "phone" },
  },
  {
    id: "partnerzy",
    phase: "po",
    icon: BadgeCheck,
    title: "Panel partnera",
    lead: "Partnerzy sami uzupełniają wizytówkę i stoisko, a kontakty zbierają za zgodą uczestników.",
    points: [
      { text: "Wizytówka, oferta i materiały do pobrania — publikowane po akceptacji organizatora" },
      { text: "Zapotrzebowanie na stoisko i godziny montażu w jednym miejscu" },
      { text: "Kontakty od uczestników za ich zgodą, z eksportem do CSV" },
    ],
    feature: "partner_portal",
    image: { src: "/funkcje/partner.webp", alt: "Panel partnera z wizytówką firmy", kind: "desktop" },
  },
  {
    id: "zdjecia",
    phase: "po",
    icon: Camera,
    title: "Zdjęcia z wydarzenia",
    lead: "Fotograf wgrywa zdjęcia przez link, a uczestnicy oglądają je w swoim panelu.",
    points: [
      { text: "Link dla fotografa — bez zakładania konta" },
      { text: "Galeria dla uczestników, którzy byli na wydarzeniu — opcjonalnie ze znakiem wodnym" },
      { text: "Publiczna sekcja „Galeria” na stronie wydarzenia", feature: "photo_gallery" },
    ],
    feature: "event_photos",
    image: { src: "/funkcje/zdjecia.webp", alt: "Galeria zdjęć z wydarzenia w panelu organizatora", kind: "desktop" },
  },
];

/** Wyróżniki Eventro — krótko, bez liczb i deklaracji, których nie da się sprawdzić w aplikacji. */
export const DIFFERENTIATORS: { title: string; text: string }[] = [
  {
    title: "Bez aplikacji do instalowania",
    text: "Uczestnicy, obsługa i partnerzy korzystają z przeglądarki — wystarczy link.",
  },
  {
    title: "Cały event w jednym narzędziu",
    text: "Strona, bilety, recepcja, posiłki, Q&A, networking i partnerzy — bez łączenia kilku usług.",
  },
  {
    title: "W barwach Twojego wydarzenia",
    text: "Kolor i logo wydarzenia na stronie, w panelu uczestnika, w mailach i na identyfikatorach.",
  },
  {
    title: "Kontakty za zgodą",
    text: "Wymiana kontaktów i przekazanie danych partnerom tylko po zgodzie uczestnika.",
  },
];
