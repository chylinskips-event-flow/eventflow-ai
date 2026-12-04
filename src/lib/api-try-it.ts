// „Wypróbuj” na stronie API — czysta logika (działa w przeglądarce): dostępne zapytania
// (tylko odczyt), budowanie ścieżki i podgląd polecenia z zamaskowanym kluczem.

export type TryItEndpoint = {
  key: string;
  label: string;
  /** Szablon ścieżki względem /api/v1; {id} = wybrane wydarzenie. */
  path: string;
  needsEvent: boolean;
  /** Dozwolone filtry (pola wyboru w formularzu). */
  filters?: { name: string; label: string; options: { value: string; label: string }[] }[];
};

export const TRY_IT_ENDPOINTS: TryItEndpoint[] = [
  { key: "events", label: "Lista wydarzeń", path: "/events", needsEvent: false },
  { key: "event", label: "Wydarzenie z liczbami", path: "/events/{id}", needsEvent: true },
  {
    key: "attendees",
    label: "Uczestnicy",
    path: "/events/{id}/attendees",
    needsEvent: true,
    filters: [
      {
        name: "status",
        label: "Status",
        options: [
          { value: "", label: "wszyscy" },
          { value: "approved", label: "zatwierdzeni" },
          { value: "pending", label: "oczekujący" },
          { value: "rejected", label: "odrzuceni" },
        ],
      },
      {
        name: "checked_in",
        label: "Obecność",
        options: [
          { value: "", label: "wszyscy" },
          { value: "true", label: "obecni" },
          { value: "false", label: "nieobecni" },
        ],
      },
    ],
  },
  { key: "sessions", label: "Agenda", path: "/events/{id}/sessions", needsEvent: true },
  { key: "ticket-types", label: "Typy biletów", path: "/events/{id}/ticket-types", needsEvent: true },
  {
    key: "orders",
    label: "Zamówienia",
    path: "/events/{id}/orders",
    needsEvent: true,
    filters: [
      {
        name: "status",
        label: "Status",
        options: [
          { value: "", label: "wszystkie" },
          { value: "paid", label: "opłacone" },
          { value: "pending", label: "oczekujące" },
          { value: "cancelled", label: "anulowane" },
        ],
      },
    ],
  },
];

/** Listy w „Wypróbuj” — krótko, żeby wynik był czytelny. */
export const TRY_IT_LIMIT = 10;

/** Ścieżka zapytania (np. /events/abc/attendees?status=approved&limit=10) albo null bez wymaganego wydarzenia. */
export function buildTryItPath(endpoint: TryItEndpoint, eventId: string | null, filters: Record<string, string> = {}): string | null {
  if (endpoint.needsEvent && !eventId) return null;
  let path = endpoint.path.replace("{id}", encodeURIComponent(eventId ?? ""));
  const params = new URLSearchParams();
  for (const f of endpoint.filters ?? []) {
    const value = filters[f.name];
    if (value && f.options.some((o) => o.value === value)) params.set(f.name, value);
  }
  if (endpoint.key === "events" || endpoint.key === "attendees" || endpoint.key === "orders") {
    params.set("limit", String(TRY_IT_LIMIT));
  }
  const query = params.toString();
  if (query) path += `?${query}`;
  return path;
}

/** Klucz w podglądzie polecenia: początek i „…” (pełnego klucza nie wyświetlamy). */
export function maskKey(key: string): string {
  const k = key.trim();
  return k.length > 12 ? `${k.slice(0, 12)}…` : "evk_…";
}

/** Te same zapytania do wklejenia w terminalu (klucz zamaskowany — wstaw swój). */
export function tryItCommands(url: string, key: string): { curl: string; powershell: string } {
  const masked = maskKey(key);
  return {
    curl: `curl "${url}" -H "Authorization: Bearer ${masked}"`,
    powershell: `Invoke-RestMethod "${url}" -Headers @{ Authorization = "Bearer ${masked}" } | ConvertTo-Json -Depth 5`,
  };
}

/** Odpowiedź do wyświetlenia: sformatowany JSON albo surowy tekst. */
export function prettyBody(text: string): string {
  try {
    return JSON.stringify(JSON.parse(text), null, 2);
  } catch {
    return text;
  }
}
