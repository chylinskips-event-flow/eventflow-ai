// Panel operatora: co faktycznie obowiązuje organizację teraz (czysta logika, bez I/O).
// Przy wyłączonym billingu liczy się pakiet wybrany na czas testów (plan_selections) albo pełny
// dostęp pilotażu; po włączeniu billingu — plan z override'u / Stripe (EffectivePlan).

export type PlatformSelection = {
  plan_key: string;
  /** Nazwa z tabeli plans; null, gdy pakietu już nie ma. */
  plan_name: string | null;
  /** Nieaktywny lub usunięty pakiet nie obowiązuje (pełny dostęp pilotażu). */
  plan_active: boolean;
  selected_by_email: string | null;
  created_at: string;
  updated_at: string;
};

export type CurrentAccess =
  | { kind: "pilot"; label: string }
  | { kind: "selection"; label: string; planKey: string }
  | { kind: "billing"; label: string; planKey: string | null };

export function currentAccess(
  billingEnabled: boolean,
  selection: PlatformSelection | null,
  effective: { planKey: string | null; planName: string | null },
): CurrentAccess {
  if (billingEnabled) {
    return { kind: "billing", label: effective.planName ?? "—", planKey: effective.planKey };
  }
  if (selection && selection.plan_active) {
    return {
      kind: "selection",
      label: selection.plan_name ?? selection.plan_key,
      planKey: selection.plan_key,
    };
  }
  return { kind: "pilot", label: "Pełny dostęp (pilotaż)" };
}

/** Liczba organizacji na każdy wybrany pakiet (aktywne wybory), od najczęstszego. */
export function selectionCounts(
  selections: (PlatformSelection | null)[],
): { planKey: string; name: string; count: number }[] {
  const map = new Map<string, { planKey: string; name: string; count: number }>();
  for (const s of selections) {
    if (!s || !s.plan_active) continue;
    const entry = map.get(s.plan_key) ?? { planKey: s.plan_key, name: s.plan_name ?? s.plan_key, count: 0 };
    entry.count += 1;
    map.set(s.plan_key, entry);
  }
  return [...map.values()].sort((a, b) => b.count - a.count || a.name.localeCompare(b.name, "pl"));
}
