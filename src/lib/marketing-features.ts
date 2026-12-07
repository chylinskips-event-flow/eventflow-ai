import {
  BadgeCheck,
  BarChart3,
  BellRing,
  CalendarRange,
  Camera,
  Gamepad2,
  Handshake,
  IdCard,
  LayoutTemplate,
  MessagesSquare,
  QrCode,
  ScanLine,
  Sparkles,
  Ticket,
  UserPlus,
  Users,
  UtensilsCrossed,
  type LucideIcon,
} from "lucide-react";
import type { FeatureKey } from "@/lib/entitlements-core";

// Strony marketingowe (strona główna, /funkcje): korzyści według GRUP — organizator, uczestnik,
// partner — a w każdej grupie według ETAPU wydarzenia (przed, w trakcie, po). Każdy punkt
// odpowiada funkcji, która działa w aplikacji (sprawdzone w kodzie). Pakiet, od którego funkcja
// jest dostępna, liczy się z bazy (plans.features) — tu tylko klucz funkcji.

export type Audience = "organizator" | "uczestnik" | "partner";
export type EventPhase = "przed" | "w-trakcie" | "po";

export const PHASES: { key: EventPhase; title: string }[] = [
  { key: "przed", title: "Przed wydarzeniem" },
  { key: "w-trakcie", title: "W trakcie" },
  { key: "po", title: "Po wydarzeniu" },
];

export const AUDIENCES: { key: Audience; title: string; lead: string; icon: LucideIcon }[] = [
  {
    key: "organizator",
    title: "Dla organizatora",
    lead: "Jedno narzędzie od strony i biletów, przez recepcję i salę, po raport z wydarzenia.",
    icon: BarChart3,
  },
  {
    key: "uczestnik",
    title: "Dla uczestnika",
    lead: "Wszystko w telefonie, bez instalowania aplikacji. Kontakty z wydarzenia zostają na liście także po nim.",
    icon: Users,
  },
  {
    key: "partner",
    title: "Dla partnera",
    lead: "Własny panel do przygotowania stoiska i zbierania kontaktów od uczestników, którzy się na to zgodzą.",
    icon: Handshake,
  },
];

export type Benefit = {
  text: string;
  phase: EventPhase;
  /** Moduł z opisem na /funkcje (kotwica). */
  module?: string;
  /** Funkcja planu — gdy nie ma jej w każdym pakiecie. */
  feature?: FeatureKey;
  /** Wymaga włączenia kontaktów partnerów (PARTNER_LEADS_ENABLED + akceptacja prawna). */
  needsPartnerLeads?: boolean;
  /** Pokazywana na karcie grupy na stronie głównej (po jednej na etap). */
  home?: true;
};

export const BENEFITS: Record<Audience, Benefit[]> = {
  organizator: [
    { phase: "przed", text: "Strona wydarzenia w kolorze i z logo", module: "strona-wydarzenia", home: true },
    { phase: "przed", text: "Rejestracja z zatwierdzaniem i import gości", module: "rejestracja" },
    { phase: "przed", text: "Bilety płatne przez Przelewy24 i kody rabatowe", module: "bilety", feature: "tickets_paid" },
    { phase: "przed", text: "Identyfikatory PDF do druku", module: "identyfikatory", feature: "badges" },
    { phase: "w-trakcie", text: "Recepcja ze skanerem QR i link dla obsługi", module: "recepcja", home: true },
    { phase: "w-trakcie", text: "Posiłki i strefy wejścia na kod QR", module: "posilki-strefy" },
    { phase: "w-trakcie", text: "Q&A, ankiety, rzutnik i panel prowadzącego", module: "qa-ankiety", feature: "live_qa" },
    { phase: "w-trakcie", text: "Business Mixer: rundy rozmów przy stolikach", module: "business-mixer", feature: "business_mixer" },
    { phase: "w-trakcie", text: "Grywalizacja: zadania, punkty i ranking", module: "grywalizacja", feature: "gamification" },
    { phase: "po", text: "Raport: frekwencja, sprzedaż, oceny sesji, networking", module: "raport", home: true },
    { phase: "po", text: "Eksport uczestników z obecnością i rozliczenia do CSV", module: "raport" },
    { phase: "po", text: "Zdjęcia od fotografa w jednym miejscu", module: "zdjecia" },
  ],
  uczestnik: [
    { phase: "przed", text: "Zapis przez link, bez zakładania konta i aplikacji", module: "rejestracja" },
    { phase: "przed", text: "Bilet z kodem QR w mailu", module: "rejestracja", home: true },
    { phase: "przed", text: "Agenda i własna „Moja agenda”", module: "panel-uczestnika" },
    { phase: "w-trakcie", text: "Wejście na kod QR z telefonu", module: "panel-uczestnika" },
    { phase: "w-trakcie", text: "Dopasowania AI: z kim porozmawiać i od czego zacząć", module: "networking", home: true },
    { phase: "w-trakcie", text: "Pytania do prelegentów, głosowanie i ankiety", module: "qa-ankiety", feature: "live_qa" },
    { phase: "w-trakcie", text: "Zadania, punkty i nagrody", module: "grywalizacja", feature: "gamification" },
    { phase: "po", text: "Lista kontaktów z prywatnymi notatkami", module: "kontakty" },
    { phase: "po", text: "Przypomnienia „do odezwania się”", module: "kontakty", home: true },
    { phase: "po", text: "Mail z podsumowaniem nawiązanych kontaktów", module: "kontakty" },
    { phase: "po", text: "Zdjęcia z wydarzenia w panelu uczestnika", module: "zdjecia" },
  ],
  partner: [
    { phase: "przed", text: "Zaproszenie do panelu i logowanie bez hasła", module: "partnerzy", feature: "partner_portal" },
    { phase: "przed", text: "Wizytówka, oferta i materiały do pobrania", module: "partnerzy", feature: "partner_portal", home: true },
    { phase: "przed", text: "Zapotrzebowanie na stoisko i godziny montażu", module: "partnerzy", feature: "partner_portal" },
    { phase: "w-trakcie", text: "Kod QR stoiska: kontakty od uczestników za ich zgodą", module: "kontakty-partnera", feature: "partner_portal", needsPartnerLeads: true, home: true },
    { phase: "w-trakcie", text: "Krótkie pytania do osób odwiedzających stoisko", module: "kontakty-partnera", feature: "partner_portal", needsPartnerLeads: true },
    { phase: "w-trakcie", text: "Profil na stronie wydarzenia i w panelu uczestnika", module: "partnerzy", feature: "partner_portal" },
    { phase: "po", text: "Lista kontaktów z eksportem do CSV", module: "kontakty-partnera", feature: "partner_portal", needsPartnerLeads: true, home: true },
    { phase: "po", text: "Wycofana zgoda usuwa kontakt z listy", module: "kontakty-partnera", feature: "partner_portal", needsPartnerLeads: true },
  ],
};

export type MarketingPoint = { text: string; feature?: FeatureKey };

export type MarketingModule = {
  id: string;
  audience: Audience;
  icon: LucideIcon;
  title: string;
  lead: string;
  points: MarketingPoint[];
  /** Funkcja planu dla całego modułu (null = w każdym pakiecie). */
  feature: FeatureKey | null;
  image: { src: string; alt: string; kind: "desktop" | "phone" };
  /** Wymaga włączenia kontaktów partnerów — do tego czasu „Wkrótce”. */
  needsPartnerLeads?: boolean;
};

export const MODULES: MarketingModule[] = [
  // ── Organizator ──
  {
    id: "strona-wydarzenia",
    audience: "organizator",
    icon: LayoutTemplate,
    title: "Strona wydarzenia w Twoich barwach",
    lead: "Gotowa strona z agendą, prelegentami i biletami, w kolorze i z logo wydarzenia.",
    points: [
      { text: "Kolor akcentu i logo na stronie, w mailach i na identyfikatorach" },
      { text: "Agenda, prelegenci i partnerzy aktualizowani z panelu" },
      { text: "Własny układ strony: kolejność bloków, wideo, odliczanie, opinie, logotypy i inne sekcje", feature: "page_builder" },
      { text: "Własny adres w domenie Eventro, np. nazwa.eventro.pl", feature: "subdomains" },
    ],
    feature: null,
    image: { src: "/funkcje/strona-wydarzenia.webp", alt: "Strona wydarzenia z nagłówkiem w kolorze wydarzenia", kind: "desktop" },
  },
  {
    id: "bilety",
    audience: "organizator",
    icon: Ticket,
    title: "Bilety i płatności",
    lead: "Bilety bezpłatne i płatne, z pulą miejsc, oknem sprzedaży i kodami rabatowymi.",
    points: [
      { text: "Typy biletów z pulą miejsc i terminem sprzedaży" },
      { text: "Sprzedaż przez Przelewy24, pieniądze trafiają na konto organizatora", feature: "tickets_paid" },
      { text: "Kody rabatowe procentowe i kwotowe", feature: "tickets_paid" },
      { text: "Rezerwacja miejsca na czas płatności, więc pula biletów nie zostanie przekroczona" },
    ],
    feature: "tickets_free",
    image: { src: "/funkcje/bilety.webp", alt: "Panel biletów z typami biletów i sprzedażą", kind: "desktop" },
  },
  {
    id: "recepcja",
    audience: "organizator",
    icon: ScanLine,
    title: "Recepcja i skaner QR",
    lead: "Meldowanie skanerem w telefonie albo z listy uczestników.",
    points: [
      { text: "Skaner kodów QR w przeglądarce telefonu" },
      { text: "Lista z wyszukiwaniem i licznikiem obecnych" },
      { text: "Link dla obsługi recepcji bez zakładania kont, który wyłączysz jednym kliknięciem" },
    ],
    feature: "reception_checkin",
    image: { src: "/funkcje/recepcja.webp", alt: "Panel recepcji z licznikiem obecności", kind: "desktop" },
  },
  {
    id: "identyfikatory",
    audience: "organizator",
    icon: IdCard,
    title: "Identyfikatory do druku",
    lead: "Plik PDF z identyfikatorami wszystkich uczestników, gotowy do druku.",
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
    audience: "organizator",
    icon: UtensilsCrossed,
    title: "Posiłki i strefy wejścia",
    lead: "Lunch, bankiet albo strefa VIP: obsługa sprawdza uprawnienia po kodzie QR uczestnika.",
    points: [
      { text: "Wydawanie posiłków przez obsługę z linku, bez podwójnego wydania" },
      { text: "Strefy wejścia z listą uprawnionych osób" },
      { text: "Rozliczenie posiłków z lokalem w pliku CSV" },
    ],
    feature: null,
    image: { src: "/funkcje/posilki.webp", alt: "Panel posiłków z licznikiem wydanych", kind: "desktop" },
  },
  {
    id: "qa-ankiety",
    audience: "organizator",
    icon: MessagesSquare,
    title: "Q&A, ankiety i oceny sesji",
    lead: "Publiczność zadaje pytania i głosuje, prowadzący widzi je na bieżąco.",
    points: [
      { text: "Pytania z sali z głosowaniem, najwyżej oceniane na górze listy" },
      { text: "Ankiety na żywo i oceny sesji" },
      { text: "Ekran rzutnika i osobny panel dla prowadzącego" },
    ],
    feature: "live_qa",
    image: { src: "/funkcje/qa.webp", alt: "Ekran rzutnika z pytaniami z sali", kind: "desktop" },
  },
  {
    id: "business-mixer",
    audience: "organizator",
    icon: Handshake,
    title: "Business Mixer",
    lead: "Rundy rozmów przy stolikach. W każdej rundzie uczestnicy siadają z innymi osobami.",
    points: [
      { text: "Automatyczny plan stolików na kolejne rundy, bez powtarzania tych samych par" },
      { text: "Pytania na rozpoczęcie rozmowy przy każdym stoliku" },
      { text: "Ekran rzutnika z licznikiem czasu; uczestnik widzi swój stolik w telefonie" },
    ],
    feature: "business_mixer",
    image: { src: "/funkcje/mixer.webp", alt: "Ekran rzutnika Business Mixera ze stolikami", kind: "desktop" },
  },
  {
    id: "raport",
    audience: "organizator",
    icon: BarChart3,
    title: "Raport po wydarzeniu",
    lead: "Najważniejsze liczby z wydarzenia i dane do pobrania.",
    points: [
      { text: "Frekwencja: zarejestrowani, obecni i odsetek obecności" },
      { text: "Sprzedaż biletów, najlepiej ocenione sesje i pytania z sali" },
      { text: "Networking i kontakty partnerów, posiłki i strefy" },
      { text: "Raport i lista uczestników z obecnością do pobrania w CSV" },
    ],
    feature: null,
    image: { src: "/funkcje/raport.webp", alt: "Raport po wydarzeniu z frekwencją i sprzedażą", kind: "desktop" },
  },
  {
    id: "zdjecia",
    audience: "organizator",
    icon: Camera,
    title: "Zdjęcia z wydarzenia",
    lead: "Fotograf wgrywa zdjęcia przez link, a uczestnicy oglądają je w swoim panelu.",
    points: [
      { text: "Link dla fotografa, bez zakładania konta" },
      { text: "Galeria dla uczestników obecnych na wydarzeniu, opcjonalnie ze znakiem wodnym" },
      { text: "Publiczna sekcja „Galeria” na stronie wydarzenia", feature: "photo_gallery" },
    ],
    feature: "event_photos",
    image: { src: "/funkcje/zdjecia.webp", alt: "Galeria zdjęć z wydarzenia w panelu organizatora", kind: "desktop" },
  },
  // ── Uczestnik ──
  {
    id: "rejestracja",
    audience: "uczestnik",
    icon: UserPlus,
    title: "Rejestracja bez aplikacji",
    lead: "Zapis przez link. Kod QR do wejścia przychodzi mailem.",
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
    id: "panel-uczestnika",
    audience: "uczestnik",
    icon: CalendarRange,
    title: "Panel uczestnika w telefonie",
    lead: "Kod QR, agenda i informacje o wydarzeniu w przeglądarce telefonu, bez instalowania aplikacji.",
    points: [
      { text: "„Co teraz trwa” i własna „Moja agenda”" },
      { text: "Kod QR do wejścia zawsze pod ręką" },
      { text: "Prelegenci, partnerzy i ich oferty" },
    ],
    feature: null,
    image: { src: "/funkcje/panel-uczestnika.webp", alt: "Panel uczestnika na telefonie z kodem QR", kind: "phone" },
  },
  {
    id: "networking",
    audience: "uczestnik",
    icon: Sparkles,
    title: "Networking z dopasowaniem AI",
    lead: "Uczestnik widzi, z kim warto porozmawiać i dlaczego. Może odszukać tę osobę na miejscu i wymienić się kontaktem.",
    points: [
      { text: "Dopasowania AI na podstawie profili i celów uczestników, z uzasadnieniem" },
      { text: "Pierwsze pytanie do rozmowy przy każdej podpowiedzi" },
      { text: "Wymiana kontaktów kodem QR i prośby o kontakt za zgodą obu stron" },
    ],
    feature: null,
    image: { src: "/funkcje/networking.webp", alt: "Polecane kontakty z uzasadnieniem dopasowania na telefonie", kind: "phone" },
  },
  {
    id: "grywalizacja",
    audience: "uczestnik",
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
    id: "kontakty",
    audience: "uczestnik",
    icon: BellRing,
    title: "Kontakty, które nie przepadną",
    lead: "Po wydarzeniu poznane osoby są na jednej liście, z przypomnieniem, do kogo jeszcze się odezwać.",
    points: [
      { text: "Lista kontaktów z e-mailem i prywatną notatką do każdej osoby" },
      { text: "Przypomnienia „do odezwania się” w panelu, oznaczenie „zrobione” jednym kliknięciem" },
      { text: "Dzień po wydarzeniu mail z listą nawiązanych kontaktów" },
    ],
    feature: null,
    image: { src: "/funkcje/kontakty.webp", alt: "Lista kontaktów z przypomnieniem o odezwaniu się", kind: "phone" },
  },
  // ── Partner ──
  {
    id: "partnerzy",
    audience: "partner",
    icon: BadgeCheck,
    title: "Panel partnera",
    lead: "Partnerzy sami przygotowują wizytówkę, materiały i stoisko, a organizator je akceptuje.",
    points: [
      { text: "Zaproszenie mailem, logowanie bez hasła" },
      { text: "Wizytówka, oferta i materiały do pobrania, publikowane po akceptacji organizatora" },
      { text: "Zapotrzebowanie na stoisko i godziny montażu w jednym miejscu" },
    ],
    feature: "partner_portal",
    image: { src: "/funkcje/partner.webp", alt: "Panel partnera z wizytówką firmy", kind: "desktop" },
  },
  {
    id: "kontakty-partnera",
    audience: "partner",
    icon: QrCode,
    title: "Kontakty od uczestników",
    lead: "Uczestnik skanuje kod QR stoiska i sam decyduje, czy przekazać partnerowi swoje dane.",
    points: [
      { text: "Kod QR stoiska i zgoda uczestnika przed przekazaniem danych" },
      { text: "Krótkie pytania dla odwiedzających, zatwierdzane przez organizatora" },
      { text: "Lista kontaktów z eksportem CSV; wycofana zgoda usuwa kontakt" },
    ],
    feature: "partner_portal",
    image: { src: "/funkcje/partner-kontakty.webp", alt: "Pytania przy stoisku w panelu partnera", kind: "desktop" },
    needsPartnerLeads: true,
  },
];

/** Wyróżniki Eventro — krótko, bez liczb i deklaracji, których nie da się sprawdzić w aplikacji. */
export const DIFFERENTIATORS: { title: string; text: string }[] = [
  {
    title: "Bez aplikacji do instalowania",
    text: "Uczestnicy, obsługa i partnerzy korzystają z przeglądarki. Wystarczy link.",
  },
  {
    title: "Cały event w jednym narzędziu",
    text: "Strona, bilety, recepcja, posiłki, Q&A, networking i partnerzy w jednym panelu.",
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
