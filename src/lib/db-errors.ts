// Błąd odczytu z bazy to NIE to samo co „nie ma takiego rekordu”.
//
// Pod obciążeniem Supabase potrafi chwilowo nie odpowiedzieć (limit czasu, zerwane połączenie, 5xx).
// Dawniej takie błędy zamieniały się w null/[] i uczestnik widział „Wydarzenie nie zostało znalezione”,
// „Sesja wygasła” albo widok niezalogowanego z przyciskiem „Zarejestruj się” — i odświeżał, dokładając ruchu.
// Odczyty, od których zależy „kim jesteś” i „czy to istnieje”, rzucają teraz TransientDbError:
// strony trafiają do ekranu błędu z przyciskiem „Spróbuj ponownie”, akcje zwracają TRANSIENT_MESSAGE.

/** Komunikat dla uczestnika przy chwilowym problemie z bazą. */
export const TRANSIENT_MESSAGE = "Chwilowy problem z połączeniem. Spróbuj ponownie za chwilę.";

export class TransientDbError extends Error {
  readonly code: string;
  constructor(what: string, code?: string | null) {
    // Tylko nazwa odczytu i kod błędu — bez danych zapytania (adresy, tokeny).
    super(`[db] ${what} read failed${code ? `: ${code}` : ""}`);
    this.name = "TransientDbError";
    this.code = code ?? "";
  }
}

/** Rzuca TransientDbError, gdy zapytanie zwróciło błąd. */
export function throwIfDbError(what: string, error: { code?: string | null } | null | undefined): void {
  if (error) throw new TransientDbError(what, error.code);
}

export function isTransientDbError(e: unknown): e is TransientDbError {
  return e instanceof TransientDbError || (e instanceof Error && e.name === "TransientDbError");
}

/** Brak funkcji SQL (migracja jeszcze niewgrana albo nieodświeżony schemat PostgREST). */
export function isMissingDbFunction(error: { code?: string | null } | null | undefined): boolean {
  return error?.code === "PGRST202" || error?.code === "42883";
}
