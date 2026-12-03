import { Building2, Crown, Rocket, Sprout, type LucideIcon } from "lucide-react";

// Wygląd kart pakietów: kolor, ikona i krótki opis „dla kogo”. Klasy są pełnymi napisami,
// żeby Tailwind je wygenerował. Nieznany pakiet (np. dodany w bazie) dostaje motyw neutralny.

export type PlanTheme = {
  icon: LucideIcon;
  tagline: string;
  /** Pasek u góry karty. */
  bar: string;
  /** Kafelek ikony. */
  tile: string;
  /** Znaczniki przy funkcjach. */
  check: string;
  /** Kropka przy nazwie w tabeli porównania. */
  dot: string;
  /** Przycisk wyboru. */
  button: string;
};

const THEMES: Record<string, PlanTheme> = {
  free: {
    icon: Sprout,
    tagline: "Na start i mniejsze spotkania",
    bar: "bg-slate-300",
    tile: "bg-slate-100 text-slate-700",
    check: "text-slate-500",
    dot: "bg-slate-400",
    button: "bg-slate-900 text-white hover:bg-slate-800",
  },
  pro: {
    icon: Rocket,
    tagline: "Dla wydarzeń z biletami płatnymi",
    bar: "bg-sky-500",
    tile: "bg-sky-100 text-sky-700",
    check: "text-sky-600",
    dot: "bg-sky-500",
    button: "bg-sky-700 text-white hover:bg-sky-800",
  },
  business: {
    icon: Building2,
    tagline: "Dla konferencji z partnerami",
    bar: "bg-primary",
    tile: "bg-primary/10 text-primary",
    check: "text-primary",
    dot: "bg-primary",
    button: "bg-primary text-primary-foreground hover:bg-primary/90",
  },
  enterprise: {
    icon: Crown,
    tagline: "Indywidualne warunki i marka",
    bar: "bg-amber-500",
    tile: "bg-amber-100 text-amber-800",
    check: "text-amber-700",
    dot: "bg-amber-500",
    button: "bg-amber-700 text-white hover:bg-amber-800",
  },
};

export function planTheme(key: string): PlanTheme {
  return THEMES[key] ?? THEMES.free;
}
