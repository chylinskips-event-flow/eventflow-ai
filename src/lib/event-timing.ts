import { DEFAULT_TIMEZONE } from "@/lib/timezones";

/** Dzień kalendarzowy (RRRR-MM-DD) w strefie wydarzenia. */
function dayKey(date: Date, timeZone: string): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(date);
}

/**
 * Krótka etykieta czasu wydarzenia dla panelu uczestnika: „Trwa teraz”, „Zakończone”, „Dziś”,
 * „Jutro”, „Za 5 dni”. Dni liczone kalendarzowo w strefie wydarzenia, nie co 24 godziny.
 * null, gdy nie ma czego pokazać (brak daty albo termin minął, a wydarzenie nie ma statusu).
 */
export function eventTimingLabel(
  event: { status: string; starts_at: string | null; timezone: string | null },
  now: Date = new Date(),
): string | null {
  if (event.status === "live") return "Trwa teraz";
  if (event.status === "completed" || event.status === "archived") return "Zakończone";
  if (!event.starts_at) return null;
  const tz = event.timezone || DEFAULT_TIMEZONE;
  const start = new Date(event.starts_at);
  const days = Math.round(
    (Date.parse(dayKey(start, tz)) - Date.parse(dayKey(now, tz))) / 86_400_000,
  );
  if (days < 0) return null;
  if (days === 0) return "Dziś";
  if (days === 1) return "Jutro";
  return `Za ${days} dni`;
}
