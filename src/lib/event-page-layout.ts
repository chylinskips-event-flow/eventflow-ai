// Układ strony wydarzenia: bloki stałe (opis, prelegenci, agenda, partnerzy, rejestracja) i sekcje
// dodatkowe na jednej liście, w kolejności ustawionej przez organizatora. Czysta logika, client-safe.
//
// Bloki stałe są wierszami event_sections z typem blok_* i pustą treścią. Wydarzenia sprzed tej
// zmiany nie mają takich wierszy — wtedy układ jest dawny: cztery bloki na górze, sekcje dodatkowe
// pod nimi, rejestracja na końcu. Wiersze powstają przy pierwszej zmianie kolejności lub widoczności.

import type { BuiltinBlockType, EventSection, SectionType } from "./event-sections";

export const BUILTIN_BLOCKS: BuiltinBlockType[] = [
  "blok_opis",
  "blok_prelegenci",
  "blok_agenda",
  "blok_partnerzy",
  "blok_rejestracja",
];

export const BUILTIN_LABELS: Record<BuiltinBlockType, string> = {
  blok_opis: "O wydarzeniu",
  blok_prelegenci: "Prelegenci",
  blok_agenda: "Agenda",
  blok_partnerzy: "Partnerzy",
  blok_rejestracja: "Rejestracja i bilety",
};

/** Domyślne nazwy bloków w menu strony (rejestracja: „Bilety”, gdy wydarzenie sprzedaje bilety). */
export const BUILTIN_MENU_LABELS: Record<BuiltinBlockType, string> = {
  blok_opis: "O wydarzeniu",
  blok_prelegenci: "Prelegenci",
  blok_agenda: "Agenda",
  blok_partnerzy: "Partnerzy",
  blok_rejestracja: "Rejestracja / Bilety",
};

/** Gdzie w panelu organizator wypełnia blok stały (ścieżka względem /admin/events/{id}). */
export const BUILTIN_EDIT: Record<BuiltinBlockType, { path: string; label: string }> = {
  blok_opis: { path: "/content?tab=opis", label: "Sekcje opisu" },
  blok_prelegenci: { path: "/speakers", label: "Prelegenci" },
  blok_agenda: { path: "/sessions", label: "Agenda" },
  blok_partnerzy: { path: "/partners", label: "Partnerzy" },
  blok_rejestracja: { path: "/tickets", label: "Bilety" },
};

/** Blok, którego nie da się ukryć: przyciski na górze strony prowadzą do #register. */
export const ALWAYS_VISIBLE_BLOCK: BuiltinBlockType = "blok_rejestracja";

export function isBuiltinBlock(type: string): type is BuiltinBlockType {
  return (BUILTIN_BLOCKS as string[]).includes(type);
}

export type LayoutItem =
  | {
      kind: "builtin";
      /** id wiersza albo `builtin:{typ}`, gdy wiersza jeszcze nie ma. */
      key: string;
      type: BuiltinBlockType;
      enabled: boolean;
      /** true = wiersza nie ma jeszcze w bazie (domyślne miejsce bloku). */
      virtual: boolean;
      /** Treść wiersza bloku — tylko `style` (wygląd); pusta dla bloku bez wiersza. */
      content: Record<string, unknown>;
    }
  | { kind: "section"; key: string; type: SectionType; enabled: boolean; section: EventSection };

export const virtualKey = (type: BuiltinBlockType) => `builtin:${type}`;

/** Lista bloków i sekcji w kolejności strony (wszystkie, także ukryte). */
export function resolvePageLayout(rows: EventSection[]): LayoutItem[] {
  const sorted = [...rows].sort((a, b) => a.position - b.position || a.created_at.localeCompare(b.created_at));
  const seen = new Set<BuiltinBlockType>();
  const items: LayoutItem[] = [];
  for (const row of sorted) {
    if (isBuiltinBlock(row.type)) {
      if (seen.has(row.type)) continue; // podwójny wiersz (wyścig zapisów) — liczy się pierwszy
      seen.add(row.type);
      items.push({
        kind: "builtin",
        key: row.id,
        type: row.type,
        enabled: row.type === ALWAYS_VISIBLE_BLOCK ? true : row.enabled,
        virtual: false,
        content: row.content ?? {},
      });
    } else {
      items.push({ kind: "section", key: row.id, type: row.type, enabled: row.enabled, section: row });
    }
  }

  const missingTop = BUILTIN_BLOCKS.filter((t) => t !== "blok_rejestracja" && !seen.has(t)).map(
    (type): LayoutItem => ({ kind: "builtin", key: virtualKey(type), type, enabled: true, virtual: true, content: {} }),
  );
  const result = [...missingTop, ...items];
  if (!seen.has("blok_rejestracja")) {
    result.push({ kind: "builtin", key: virtualKey("blok_rejestracja"), type: "blok_rejestracja", enabled: true, virtual: true, content: {} });
  }
  return result;
}

/** Widoczne elementy strony publicznej. */
export function visibleLayout(rows: EventSection[]): LayoutItem[] {
  return resolvePageLayout(rows).filter((i) => i.enabled);
}

/**
 * Nowa kolejność z panelu → lista kluczy po walidacji: tylko znane klucze, każdy raz,
 * brakujące (np. dodane w innej karcie) dopisane na końcu w dotychczasowej kolejności.
 */
export function normalizeOrder(layout: LayoutItem[], ordered: string[]): string[] {
  const out: string[] = [];
  for (const raw of ordered) {
    const key = findLayoutItem(layout, raw)?.key;
    if (key && !out.includes(key)) out.push(key);
  }
  for (const item of layout) if (!out.includes(item.key)) out.push(item.key);
  return out;
}

/**
 * Element układu po kluczu z panelu. Klucz `builtin:{typ}` trafia też w zapisany już wiersz bloku —
 * panel mógł go wysłać, zanim odświeżył listę po pierwszym zapisie układu.
 */
export function findLayoutItem(layout: LayoutItem[], key: string): LayoutItem | undefined {
  const exact = layout.find((i) => i.key === key);
  if (exact) return exact;
  if (!key.startsWith("builtin:")) return undefined;
  const type = key.slice("builtin:".length);
  return layout.find((i) => i.kind === "builtin" && i.type === type);
}
