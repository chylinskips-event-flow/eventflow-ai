"use server";

import { revalidatePath } from "next/cache";
import { invalidatePublicEvent } from "@/lib/public-event-tags";
import { getOwnEvent } from "@/lib/events";
import { createAdminClient } from "@/lib/supabase/admin";
import { parseExternalSiteUrl } from "@/lib/external-site";
import { customDomainCollision } from "@/lib/external-site-server";

export type SiteFormState = { status: "idle" } | { status: "success"; message: string } | { status: "error"; message: string };

/**
 * Własna strona wydarzenia: włączenie z adresem (opcjonalnie z przekierowaniem gości na ten adres)
 * albo wyłączenie (strona w Eventro jako główna).
 */
export async function saveExternalSite(eventId: string, _prev: SiteFormState, formData: FormData): Promise<SiteFormState> {
  const event = await getOwnEvent(eventId);
  if (!event) return { status: "error", message: "Brak dostępu do wydarzenia." };

  const enabled = formData.get("own_site") === "on";
  let url: string | null = null;
  let redirectGuests = false;
  if (enabled) {
    redirectGuests = formData.get("external_site_redirect") === "on";
    const parsed = parseExternalSiteUrl(formData.get("external_site_url"), process.env.ROOT_DOMAIN ?? "eventro.pl", {
      forRedirect: redirectGuests,
    });
    if (!parsed.ok) return { status: "error", message: parsed.message };
    if (!parsed.url) return { status: "error", message: "Podaj adres swojej strony wydarzenia." };
    url = parsed.url;
    if (redirectGuests) {
      const collision = await customDomainCollision(url);
      if (collision) return { status: "error", message: collision };
    }
  }

  const { error } = await createAdminClient()
    .from("events")
    .update({ external_site_url: url, external_site_redirect: redirectGuests, updated_at: new Date().toISOString() })
    .eq("id", event.id);
  if (error) {
    console.error("[site] save failed", JSON.stringify({ code: error.code }));
    return { status: "error", message: "Nie udało się zapisać. Spróbuj ponownie." };
  }
  invalidatePublicEvent(event.id);
  revalidatePath(`/admin/events/${event.id}`, "layout");
  revalidatePath(`/e/${event.slug}`, "layout");
  return {
    status: "success",
    message: !url
      ? "Zapisano: główną stroną wydarzenia jest strona w Eventro."
      : redirectGuests
        ? "Zapisano: goście trafią na Twoją stronę."
        : "Zapisano: masz własną stronę wydarzenia.",
  };
}
