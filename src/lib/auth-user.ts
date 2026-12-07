import { cache } from "react";
import { createClient } from "@/lib/supabase/server";

export type AuthUser = { id: string; email: string | null };

/**
 * Zalogowany użytkownik — raz na żądanie (layout, strona i getOwnEvent/getOwnOrganization pytały
 * o to samo kilka razy, jedno po drugim).
 *
 * getClaims() weryfikuje podpis tokenu sesji: przy kluczach asymetrycznych lokalnie (klucze
 * publiczne projektu w pamięci), przy kluczu HS256 przez serwer Auth (jak getUser). Sesję na tym
 * samym żądaniu sprawdza też middleware (getUser), a dane i tak chroni RLS w bazie.
 */
export const getCurrentAuthUser = cache(async (): Promise<AuthUser | null> => {
  const supabase = await createClient();
  const { data, error } = await supabase.auth.getClaims();
  const claims = data?.claims;
  if (!error && claims && typeof claims.sub === "string" && claims.sub) {
    return { id: claims.sub, email: typeof claims.email === "string" ? claims.email : null };
  }
  // Brak sesji albo błąd weryfikacji — rozstrzyga serwer Auth.
  const {
    data: { user },
  } = await supabase.auth.getUser();
  return user ? { id: user.id, email: user.email ?? null } : null;
});
