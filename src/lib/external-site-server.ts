// Własna strona wydarzenia — odczyty po stronie serwera (service_role).
import { cache } from "react";
import { createAdminClient } from "@/lib/supabase/admin";
import { hostVariants } from "@/lib/external-site";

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

/**
 * Czy host adresu docelowego jest własną domeną wydarzenia w Eventro (przekierowanie prowadziłoby
 * z powrotem do Eventro, np. domenę podpięto po włączeniu przekierowania albo kolumnę zmieniono
 * z pominięciem formularza). Błąd odczytu = tak (bezpieczniej: zostajemy na stronie w Eventro).
 */
export const isCustomDomainTarget = cache(async (url: string): Promise<boolean> => {
  const { data, error } = await createAdminClient()
    .from("event_custom_domains")
    .select("domain")
    .in("domain", hostVariants(new URL(url).hostname))
    .limit(1);
  if (error) return true;
  return Boolean(data && data.length > 0);
});

/**
 * Komunikat, gdy adres strony organizatora jest podpięty w Eventro jako własna domena wydarzenia
 * (przekierowanie prowadziłoby z powrotem do Eventro), albo null. Błąd odczytu też blokuje zapis.
 */
export async function customDomainCollision(url: string): Promise<string | null> {
  const { data, error } = await createAdminClient()
    .from("event_custom_domains")
    .select("domain")
    .in("domain", hostVariants(new URL(url).hostname))
    .limit(1);
  if (error) {
    console.error("[external-site] custom domain check failed:", error.code ?? "");
    return "Nie udało się sprawdzić adresu. Spróbuj ponownie.";
  }
  if (data && data.length > 0) {
    return "Ta domena jest podpięta w Eventro jako własna domena wydarzenia. Podaj adres strony, która nie działa w Eventro.";
  }
  return null;
}
