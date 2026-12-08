// Strona wydarzenia u organizatora — odczyt po stronie serwera (service_role).
import { cache } from "react";
import { createAdminClient } from "@/lib/supabase/admin";

/**
 * Czy organizacja jest zatwierdzona przez operatora do bezpośredniego przekierowania gości
 * na stronę organizatora. Błąd odczytu albo brak tabeli (przed migracją) = nie (bezpieczniej:
 * gość zobaczy stronę pośrednią z linkiem).
 */
export const isOrganizationRedirectTrusted = cache(async (organizationId: string): Promise<boolean> => {
  const { data, error } = await createAdminClient()
    .from("organization_redirect_trust")
    .select("organization_id")
    .eq("organization_id", organizationId)
    .maybeSingle();
  if (error) return false;
  return Boolean(data);
});
