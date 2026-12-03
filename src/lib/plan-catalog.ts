import type { FeatureKey } from "@/lib/entitlements-core";

// Opisy funkcji na stronie wyboru pakietu. Który pakiet zawiera funkcję, decyduje baza
// (plans.features); tu tylko treść i grupowanie. `ready: false` = funkcja zaplanowana,
// jeszcze niedostępna w aplikacji — strona oznacza ją „Wkrótce”.

export type CatalogFeature = {
  key: FeatureKey;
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
        key: "registration",
        title: "Rejestracja uczestników",
        description: "Formularz zapisu, zatwierdzanie zgłoszeń i maile z kodem QR do wejścia.",
        ready: true,
      },
      {
        key: "tickets_free",
        title: "Bilety bezpłatne",
        description: "Typy biletów z pulą miejsc i oknem sprzedaży.",
        ready: true,
      },
      {
        key: "tickets_paid",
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
        key: "page_builder",
        title: "Kreator strony",
        description: "Sekcje treści: opis, najważniejsze punkty, FAQ, dojazd, nocleg i wezwanie do działania.",
        ready: true,
      },
      {
        key: "photo_gallery",
        title: "Sekcja „Galeria” na stronie",
        description: "Publiczna galeria zdjęć w kreatorze strony wydarzenia.",
        ready: true,
      },
      {
        key: "subdomains",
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
        key: "reception_checkin",
        title: "Recepcja i skaner QR",
        description: "Meldowanie uczestników, skaner kodów QR i link dla obsługi recepcji.",
        ready: true,
      },
      {
        key: "badges",
        title: "Identyfikatory PDF",
        description: "Identyfikatory do druku z kodem QR, logo i kolorem wydarzenia.",
        ready: true,
      },
      {
        key: "event_photos",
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
        key: "live_qa",
        title: "Q&A, ankiety i oceny sesji",
        description: "Pytania z sali, ankiety na żywo, oceny sesji, ekran rzutnika i panel prowadzącego.",
        ready: true,
      },
      {
        key: "gamification",
        title: "Grywalizacja",
        description: "Zadania, punkty, poziomy i ranking uczestników.",
        ready: true,
      },
      {
        key: "gamification_rewards",
        title: "Nagrody i loteria",
        description: "Nagrody wymieniane za punkty i losowanie zwycięzców.",
        ready: true,
      },
      {
        key: "business_mixer",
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
        key: "partner_portal",
        title: "Panel partnera",
        description: "Wizytówka i oferta partnera, materiały do pobrania, zapotrzebowanie na stoisko i kontakty od uczestników.",
        ready: true,
      },
    ],
  },
  {
    title: "Marka i integracje",
    features: [
      { key: "custom_domain", title: "Własna domena", description: "Strona wydarzenia pod domeną organizatora.", ready: false },
      { key: "white_label", title: "White-label", description: "Strony i maile bez oznaczeń Eventro.", ready: false },
      { key: "multi_edition", title: "Serie i wiele edycji", description: "Cykliczne wydarzenia i kolejne edycje w jednym miejscu.", ready: false },
      { key: "sso", title: "SSO", description: "Logowanie zespołu przez firmowe konto.", ready: false },
      { key: "api", title: "API", description: "Integracja z systemami organizatora.", ready: false },
      { key: "ai_support", title: "Wsparcie AI", description: "Asystent AI przy przygotowaniu wydarzenia.", ready: false },
    ],
  },
];

/** Funkcje dostępne w każdym pakiecie, bez osobnej flagi w planie. */
export const ALWAYS_INCLUDED: string[] = [
  "Agenda, prelegenci i panel uczestnika z kodem QR",
  "Posiłki i strefy wejścia z kontrolą po kodzie QR",
  "Wymiana kontaktów między uczestnikami",
  "Szablony maili i ekranów po rejestracji",
  "Import gości z pliku",
];

/** Zwięzła cena pakietu do kart: grosze netto za wydarzenie z bazy (plans.price_net_per_event). */
export function formatPlanPrice(plan: { key: string; price_net_per_event: number | null; currency: string | null }): {
  amount: string;
  unit: string | null;
} {
  if (plan.price_net_per_event == null) return { amount: "Wycena indywidualna", unit: null };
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
  const full = price.unit && plan.price_net_per_event !== 0 ? `${price.amount} ${price.unit}` : price.amount;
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
