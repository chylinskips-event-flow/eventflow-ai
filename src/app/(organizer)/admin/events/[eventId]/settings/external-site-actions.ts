"use server";

import { revalidatePath } from "next/cache";
import { getOwnEvent } from "@/lib/events";
import { createAdminClient } from "@/lib/supabase/admin";
import { hostVariants, normalizeExternalSiteUrl } from "@/lib/external-site";

const ROOT_DOMAIN = process.env.ROOT_DOMAIN ?? "eventro.pl";

/** Zapis adresu strony wydarzenia u organizatora (pusty = strona wydarzenia w Eventro). */
export async function updateExternalSite(
  eventId: string,
  raw: unknown,
): Promise<{ ok: boolean; error?: string; value?: string | null }> {
  const event = await getOwnEvent(eventId);
  if (!event) return { ok: false, error: "Brak dostępu do wydarzenia." };

  const normalized = normalizeExternalSiteUrl(raw, ROOT_DOMAIN);
  if (!normalized.ok) return { ok: false, error: normalized.error };

  const admin = createAdminClient();
  // Domena podpięta w Eventro jako własna domena wydarzenia prowadzi z powrotem do Eventro.
  if (normalized.value) {
    const { data: taken, error: domainError } = await admin
      .from("event_custom_domains")
      .select("domain")
      .in("domain", hostVariants(new URL(normalized.value).hostname))
      .limit(1);
    if (domainError) {
      console.error("[external-site] custom domain check failed:", domainError.code ?? "");
      return { ok: false, error: "Nie udało się sprawdzić adresu. Spróbuj ponownie." };
    }
    if (taken && taken.length > 0) {
      return {
        ok: false,
        error: "Ta domena jest podpięta w Eventro jako własna domena wydarzenia. Podaj adres strony, która nie działa w Eventro.",
      };
    }
  }

  const { error } = await admin
    .from("events")
    .update({ external_site_url: normalized.value, updated_at: new Date().toISOString() })
    .eq("id", eventId);
  if (error) {
    console.error("[external-site] update failed:", error.code ?? "", error.message);
    return { ok: false, error: "Nie udało się zapisać adresu strony." };
  }

  revalidatePath(`/admin/events/${eventId}/settings`);
  revalidatePath(`/e/${event.slug}`, "layout");
  return { ok: true, value: normalized.value };
}
