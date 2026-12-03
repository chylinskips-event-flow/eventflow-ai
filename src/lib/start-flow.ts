// Ścieżka nowego klienta: cennik → /start?plan=… → konto → organizacja → panel.
// Czyste funkcje — testowane jednostkowo.

/** Dokąd prowadzi „Wybierz pakiet” z cennika, zależnie od tego, na jakim etapie jest osoba. */
export function startRedirectPath(input: {
  /** Zweryfikowany klucz aktywnego pakietu albo null. */
  planKey: string | null;
  loggedIn: boolean;
  hasOrganization: boolean;
}): string {
  if (!input.planKey) return "/cennik";
  const plan = encodeURIComponent(input.planKey);
  if (!input.loggedIn) return `/login?plan=${plan}`;
  if (!input.hasOrganization) return `/onboarding?plan=${plan}`;
  // Konto z organizacją: strona Pakiety z wyróżnionym wyborem — zmiana dopiero po kliknięciu.
  return `/admin/billing?plan=${plan}`;
}

/** Adres powrotu z linku logowania dla osoby, która wybrała pakiet na cenniku. */
export function startNextPath(planKey: string | null): string {
  return planKey ? `/start?plan=${encodeURIComponent(planKey)}` : "/admin";
}
