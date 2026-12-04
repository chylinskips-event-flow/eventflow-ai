import type { FeatureKey } from "@/lib/entitlements-core";

// Opisy funkcji na stronie wyboru pakietu. Który pakiet zawiera funkcję, decyduje baza
// (plans.features); tu tylko treść i grupowanie. `ready: false` = funkcja zaplanowana,
// jeszcze niedostępna w aplikacji — strona oznacza ją „Wkrótce”.

export type CatalogFeature = {
  key: FeatureKey;
  /** Krótka nazwa na karcie pakietu (jedna linia). */
  short: string;
  title: string;
  description: string;
  ready: boolean;
};

export type CatalogGroup = { title: string; features: CatalogFeature[] };

export const PLAN_CATALOG: CatalogGroup[] = [
  {
    title: "Rejestracja i bilety",
    features: [
      {
        key: "registration", short: "Rejestracja",
        title: "Rejestracja uczestników",
        description: "Formularz zapisu, zatwierdzanie zgłoszeń i maile z kodem QR do wejścia.",
        ready: true,
      },
      {
        key: "tickets_free", short: "Bilety bezpłatne",
        title: "Bilety bezpłatne",
        description: "Typy biletów z pulą miejsc i oknem sprzedaży.",
        ready: true,
      },
      {
        key: "tickets_paid", short: "Bilety płatne i rabaty",
        title: "Bilety płatne i kody rabatowe",
        description: "Sprzedaż biletów przez Przelewy24 na konto organizatora, kody rabatowe.",
        ready: true,
      },
    ],
  },
  {
    title: "Strona wydarzenia",
    features: [
      {
        key: "page_builder", short: "Kreator strony",
        title: "Kreator strony",
        description: "Własny układ strony wydarzenia: kolejność i widoczność bloków oraz sekcje — tekst ze zdjęciem, wideo, odliczanie, liczby, opinie, logotypy, miejsca, FAQ, dojazd, noclegi i wezwanie do działania.",
        ready: true,
      },
      {
        key: "photo_gallery", short: "Galeria na stronie",
        title: "Sekcja „Galeria” na stronie",
        description: "Publiczna galeria zdjęć w kreatorze strony wydarzenia.",
        ready: true,
      },
      {
        key: "subdomains", short: "Subdomena wydarzenia",
        title: "Subdomena wydarzenia",
        description: "Własny adres wydarzenia w domenie Eventro, np. nazwa.eventro.pl.",
        ready: true,
      },
    ],
  },
  {
    title: "Dzień wydarzenia",
    features: [
      {
        key: "reception_checkin", short: "Recepcja i skaner QR",
        title: "Recepcja i skaner QR",
        description: "Meldowanie uczestników, skaner kodów QR i link dla obsługi recepcji.",
        ready: true,
      },
      {
        key: "badges", short: "Identyfikatory PDF",
        title: "Identyfikatory PDF",
        description: "Identyfikatory do druku z kodem QR, logo i kolorem wydarzenia.",
        ready: true,
      },
      {
        key: "event_photos", short: "Zdjęcia dla uczestników",
        title: "Zdjęcia z wydarzenia dla uczestników",
        description: "Link dla fotografa, wgrywanie zdjęć i galeria w panelu uczestników.",
        ready: true,
      },
    ],
  },
  {
    title: "Zaangażowanie i networking",
    features: [
      {
        key: "live_qa", short: "Q&A i ankiety",
        title: "Q&A, ankiety i oceny sesji",
        description: "Pytania z sali, ankiety na żywo, oceny sesji, ekran rzutnika i panel prowadzącego.",
        ready: true,
      },
      {
        key: "gamification", short: "Grywalizacja",
        title: "Grywalizacja",
        description: "Zadania, punkty, poziomy i ranking uczestników.",
        ready: true,
      },
      {
        key: "gamification_rewards", short: "Nagrody i loteria",
        title: "Nagrody i loteria",
        description: "Nagrody wymieniane za punkty i losowanie zwycięzców.",
        ready: true,
      },
      {
        key: "business_mixer", short: "Business Mixer",
        title: "Business Mixer",
        description: "Rundy rozmów przy stolikach z automatycznym planem, pytaniami na start i ekranem rzutnika.",
        ready: true,
      },
    ],
  },
  {
    title: "Partnerzy",
    features: [
      {
        key: "partner_portal", short: "Panel partnera",
        title: "Panel partnera",
        description: "Wizytówka i oferta partnera, materiały do pobrania, zapotrzebowanie na stoisko i kontakty od uczestników.",
        ready: true,
      },
    ],
  },
  {
    title: "Marka i integracje",
    features: [
      {
        key: "custom_domain", short: "Własna domena",
        title: "Własna domena",
        description: "Strona wydarzenia pod adresem Twojej firmy (np. konferencja.twojafirma.pl), z certyfikatem HTTPS.",
        ready: true,
      },
      {
        key: "white_label", short: "White-label",
        title: "White-label",
        description: "Uczestnicy i partnerzy widzą tylko Twoją markę: strony wydarzenia, panel partnera i maile bez oznaczeń Eventro.",
        ready: true,
      },
      {
        key: "multi_edition", short: "Serie wydarzeń",
        title: "Serie i wiele edycji",
        description: "Kolejna edycja jako kopia wydarzenia (bilety, strona, agenda, partnerzy) i porównanie frekwencji między edycjami.",
        ready: true,
      },
      { key: "sso", short: "SSO", title: "SSO", description: "Logowanie zespołu przez firmowe konto.", ready: false },
      {
        key: "api", short: "API",
        title: "API",
        description: "Klucze API: odczyt wydarzeń, uczestników, agendy i zamówień oraz dodawanie uczestników z innych systemów.",
        ready: true,
      },
      {
        key: "ai_support", short: "Asystent AI",
        title: "Wsparcie AI",
        description: "Asystent AI w panelu wydarzenia: odpowiada na pytania o wydarzenie i o Eventro, pisze opisy, maile, posty i pytania do ankiet.",
        ready: true,
      },
    ],
  },
];

/** Funkcje dostępne w każdym pakiecie, bez osobnej flagi w planie. */
export const ALWAYS_INCLUDED: string[] = [
  "Agenda, prelegenci i panel uczestnika z kodem QR",
  "Posiłki i strefy wejścia z kontrolą po kodzie QR",
  "Networking z dopasowaniem AI i wymiana kontaktów",
  "Szablony maili i ekranów po rejestracji",
  "Import gości z pliku",
];

/** Zwięzła cena pakietu do kart: grosze netto za wydarzenie z bazy (plans.price_net_per_event). */
export function formatPlanPrice(plan: { key: string; price_net_per_event: number | null; currency: string | null }): {
  amount: string;
  unit: string | null;
} {
  if (plan.price_net_per_event == null) return { amount: "Indywidualnie", unit: "cena ustalana indywidualnie" };
  if (plan.price_net_per_event === 0) return { amount: "0 zł", unit: "bez opłat" };
  const amount = new Intl.NumberFormat("pl-PL", {
    style: "currency",
    currency: (plan.currency ?? "PLN").toUpperCase(),
    maximumFractionDigits: plan.price_net_per_event % 100 === 0 ? 0 : 2,
    // „2 900 zł”, nie „2900 zł” (pl-PL domyślnie nie grupuje liczb czterocyfrowych).
    useGrouping: "always",
  }).format(plan.price_net_per_event / 100);
  return { amount, unit: "netto za wydarzenie" };
}

/** Opis ceny przy wybranym pakiecie (logowanie, onboarding): w okresie testów bezpłatnie. */
export function planPriceNote(
  plan: { key: string; price_net_per_event: number | null; currency: string | null },
  testMode: boolean,
): string {
  const price = formatPlanPrice(plan);
  const full =
    plan.price_net_per_event == null
      ? "wycena indywidualna"
      : price.unit && plan.price_net_per_event !== 0
        ? `${price.amount} ${price.unit}`
        : price.amount;
  if (!testMode) return full;
  return plan.price_net_per_event === 0 ? "Bezpłatnie" : `Bezpłatnie w okresie testów · cennik: ${full}`;
}

/**
 * Od którego pakietu funkcja jest dostępna — etykieta na stronach marketingowych.
 * null = funkcja bez flagi (w każdym pakiecie) albo w najtańszym pakiecie.
 */
export function planAvailabilityLabel(
  plans: { key: string; name: string; sort_order: number; features: Record<string, boolean> | null }[],
  feature: string | null,
): { label: string; everyPlan: boolean } {
  if (!feature || plans.length === 0) return { label: "W każdym pakiecie", everyPlan: true };
  const sorted = [...plans].sort((a, b) => a.sort_order - b.sort_order);
  const first = sorted.find((p) => p.features?.[feature] === true);
  if (!first) return { label: "Wkrótce", everyPlan: false };
  if (first.key === sorted[0].key) return { label: "W każdym pakiecie", everyPlan: true };
  return { label: `Od pakietu ${first.name}`, everyPlan: false };
}
